-- 2026-12-19 の決定事項（#82・#71）
-- #82 サイト内通知は作成から1年で消す。退会したら、その会員の通知を消す
-- #71 「送れなかったメール」から会員の画面へ移れるように、メールの記録に宛先の会員を残す

-- #71 メールの宛先の会員 ----------------------------------------------------------
alter table public.email_outbox add column user_id uuid references public.profiles (id) on delete set null;

-- 既存の行は、宛先のアドレスが1人の会員にだけ一致するときに埋める（通知先を変えた会員は一致しないことがある）
update public.email_outbox o set user_id = p.id
from public.profiles p
where o.user_id is null and lower(o.to_address) = lower(coalesce(p.notify_email, p.login_email))
  and (select count(*) from public.profiles q where lower(coalesce(q.notify_email, q.login_email)) = lower(o.to_address)) = 1;

create or replace function private.enqueue_mail(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.email_outbox (user_id, to_address, template, payload)
  select id, coalesce(notify_email, login_email), p_type,
         jsonb_build_object('name', full_name, 'title', p_title, 'body', p_body, 'link', p_link)
  from public.profiles where id = p_user and status <> 'withdrawn'
$$;

-- 戻り値の列が変わるので、作り直す。宛先のアドレスは引き続き返さない
drop function public.list_failed_emails();
create function public.list_failed_emails()
returns table (id uuid, created_at timestamptz, user_id uuid, member_name text, title text, attempts smallint, last_error text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_treasurer();
  return query
    select o.id, o.created_at, o.user_id, o.payload ->> 'name', o.payload ->> 'title', o.attempts,
           regexp_replace(coalesce(o.last_error, ''), '[^[:space:]<>"'',;:]+@[^[:space:]<>"'',;:]+', '（アドレス）', 'g')
    from public.email_outbox o where o.status = 'failed' order by o.created_at desc limit 100;
end $$;

-- #82 サイト内通知の保存期間 ----------------------------------------------------------
-- 未読も含めて、作成から1年たった通知を消す。サーバーが送信待ちのメールを送り終えたときに呼ぶ（purge_old_emails と同じ）
create function public.purge_old_notifications() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from public.notifications where created_at < now() - interval '1 year';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
create index on public.notifications (created_at);

-- 退会したら、その会員の通知を消す（口座情報と同じ扱い。退会するとログインできず、本人は読めない）。
-- 会計の記録と操作履歴は残す。ほかは 20261219000200_decisions.sql と同じ
create or replace function public.set_member_status(p_user uuid, p_status public.member_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_old public.member_status; v_role public.app_role; v_name text; v_admin uuid;
begin
  perform pg_advisory_xact_lock(hashtext('member_admin'));
  v_uid := private.require_treasurer();
  select p.status, r.role, p.full_name into v_old, v_role, v_name from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = p_user for update of p;
  if v_old is null then perform private.fail('会員が見つかりません'); end if;
  if v_role <> 'member' and not public.is_admin() then
    perform private.fail('会計担当者と管理者の状態を変えられるのは管理者だけです');
  end if;
  if v_old = p_status then return; end if;
  if v_old = 'withdrawn' then perform private.fail('退会した会員の状態は変更できません'); end if;
  if p_status <> 'active' then perform private.assert_not_last_admin(p_user); end if;
  if p_status = 'withdrawn' then
    if exists (select 1 from public.expense_requests where applicant_id = p_user and status = 'approved' and deleted_at is null) then
      perform private.fail('振込待ちの経費があるため退会処理できません');
    end if;
    delete from public.bank_accounts where user_id = p_user;
    delete from public.notifications where user_id = p_user;
    update public.user_roles set role = 'member', granted_by = v_uid, granted_at = now() where user_id = p_user and role <> 'member';
  end if;
  update public.profiles set status = p_status, updated_at = now() where id = p_user;
  perform private.write_audit_log(v_uid, case p_status when 'active' then 'member.resume' when 'suspended' then 'member.suspend' else 'member.withdraw' end,
    'profiles', p_user::text, jsonb_build_object('status', v_old, 'role', v_role), jsonb_build_object('status', p_status));
  if p_status in ('active', 'suspended') then
    perform private.enqueue_mail(p_user, 'status_changed',
      case p_status when 'active' then 'アカウントの利用が再開されました' else 'アカウントの利用が停止されました' end,
      case p_status when 'active' then '再びログインして利用できます。' else '利用を停止しました。詳しくは会計担当者に連絡してください。' end,
      -- 停止中はアプリを開いても使えないので、リンクを載せない
      case p_status when 'active' then '/' end);
  end if;
  if p_status = 'withdrawn' and v_role <> 'member' then
    for v_admin in select r.user_id from public.user_roles r join public.profiles p on p.id = r.user_id
                   where r.role = 'admin' and p.status = 'active' and r.user_id <> p_user loop
      perform private.notify(v_admin, 'role_changed', '会員の権限が変更されました',
        v_name || 'さんが退会したため、権限が「一般会員」になりました。', '/treasury/members/' || p_user, true);
    end loop;
  end if;
end $$;

-- 権限 ---------------------------------------------------------------------
revoke execute on function public.list_failed_emails(), public.purge_old_notifications() from public, anon, authenticated;
grant execute on function public.list_failed_emails() to authenticated;
grant execute on function public.purge_old_notifications() to service_role;
