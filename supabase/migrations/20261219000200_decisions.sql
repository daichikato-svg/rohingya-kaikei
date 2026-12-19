-- 2026-12-19 の決定事項（docs/requirements.md）のうち、DB で行うもの
-- #13 承認後・振込前の取消 / #14 徴収依頼の編集 / #15 退会した会員へのメールと送信記録の保存期間
-- #19 新規登録のログイン方法 / #27 通知先メールを直せる相手 / #28・#12 認証アプリと権限の記録 / #31 送れなかったメール

-- #19 新規登録のログイン方法 --------------------------------------------------
-- 手元の開発とテストだけで使う目印。supabase/seed.sql が入れる（クラウドには seed を入れないので、行がない）
create table private.dev_flags (name text primary key);

create or replace function private.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- フックの登録を忘れても、ここで必ず止まる
  if not private.is_keio_email(new.email) then
    raise exception 'keio.jp 以外のアカウントは登録できません';
  end if;
  -- Supabase の Email プロバイダを無効にし忘れても、Google 以外では登録させない（手元の架空会員だけは Email で作る）
  if coalesce(new.raw_app_meta_data ->> 'provider', '') <> 'google'
     and not exists (select 1 from private.dev_flags where name = 'allow_password_signup') then
    raise exception 'Google 以外の方法では登録できません';
  end if;
  insert into public.profiles (id, full_name, login_email)
  values (new.id,
          left(coalesce(private.clean(new.raw_user_meta_data ->> 'full_name'), private.clean(new.raw_user_meta_data ->> 'name'),
                        split_part(new.email, '@', 1)), 100),
          lower(new.email));
  insert into public.user_roles (user_id) values (new.id);
  perform private.write_audit_log(new.id, 'member.register', 'profiles', new.id::text);
  return new;
end $$;

-- #15 退会した会員には、通知もメールも送らない ---------------------------------
create or replace function private.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_mail boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = p_user and status <> 'withdrawn') then return; end if;
  insert into public.notifications (user_id, type, title, body, link) values (p_user, p_type, p_title, p_body, p_link);
  if p_mail then perform private.enqueue_mail(p_user, p_type, p_title, p_body, p_link); end if;
end $$;

create or replace function private.enqueue_mail(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.email_outbox (to_address, template, payload)
  select coalesce(notify_email, login_email), p_type,
         jsonb_build_object('name', full_name, 'title', p_title, 'body', p_body, 'link', p_link)
  from public.profiles where id = p_user and status <> 'withdrawn'
$$;

-- 送り終えたメール（送信済み・失敗・送らなかったもの）の記録は、90日たったら消す。サーバーがメールを送るときに呼ぶ
create function public.purge_old_emails() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from public.email_outbox where status in ('sent', 'failed', 'skipped') and created_at < now() - interval '90 days';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
create index on public.email_outbox (created_at) where status in ('sent', 'failed', 'skipped');

-- #31 送れなかったメールの一覧（会計担当者・aal2）。宛先は返さず、エラー文の中のアドレスも伏せる
create function public.list_failed_emails()
returns table (id uuid, created_at timestamptz, member_name text, title text, attempts smallint, last_error text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_treasurer();
  return query
    select o.id, o.created_at, o.payload ->> 'name', o.payload ->> 'title', o.attempts,
           regexp_replace(coalesce(o.last_error, ''), '[^[:space:]<>"'',;:]+@[^[:space:]<>"'',;:]+', '（アドレス）', 'g')
    from public.email_outbox o where o.status = 'failed' order by o.created_at desc limit 100;
end $$;

-- #13 承認したが振り込んでいない（振込額が0円の）申請は、差し戻しと削除ができる --------------
create or replace function public.return_expense(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_reason text := private.require_reason(p_reason);
begin
  v := private.lock_expense(p_id);
  if not (v.status in ('submitted', 'reviewing') or (v.status = 'approved' and private.expense_paid_total(p_id) = 0)) then
    perform private.fail('この申請は差し戻しできません（振込を記録した申請は、先に台帳で振込を取り消してください）');
  end if;
  update public.expense_requests set status = 'returned', approved_amount = null, approved_at = null, approved_by = null,
    is_self_approved = false, updated_at = now() where id = p_id;
  perform private.log_expense_event(p_id, v.status, 'returned', v_uid, v_reason);
  perform private.write_audit_log(v_uid, 'expense.return', 'expense_requests', p_id::text,
    jsonb_build_object('status', v.status, 'approved_amount', v.approved_amount), jsonb_build_object('status', 'returned', 'reason', v_reason));
  perform private.notify(v.applicant_id, 'expense_returned', '経費申請が差し戻されました', '経費申請が差し戻されました。理由を確認して修正してください。', '/expenses/' || p_id, true);
end $$;

create or replace function public.delete_expense(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_reason text := private.require_reason(p_reason);
begin
  v := private.lock_expense(p_id);
  if v.submitted_at is null or v.status = 'paid' or (v.status = 'approved' and private.expense_paid_total(p_id) <> 0) then
    perform private.fail('削除できるのは、承認前の申請と、承認後にまだ振り込んでいない申請だけです');
  end if;
  -- 承認済みのものは、承認の記録を外してから削除する（削除した申請は承認済みのままにしない）
  update public.expense_requests set deleted_at = now(), updated_at = now(),
    status = case when v.status = 'approved' then 'returned' else v.status end,
    approved_amount = case when v.status = 'approved' then null else approved_amount end,
    approved_at = case when v.status = 'approved' then null else approved_at end,
    approved_by = case when v.status = 'approved' then null else approved_by end,
    is_self_approved = case when v.status = 'approved' then false else is_self_approved end
  where id = p_id;
  perform private.write_audit_log(v_uid, 'expense.delete', 'expense_requests', p_id::text, to_jsonb(v), jsonb_build_object('reason', v_reason));
  if v.status = 'approved' then
    -- 申請者には削除した申請が見えないので、理由はサイト内の通知に書く。メールには理由を載せない
    perform private.notify(v.applicant_id, 'expense_cancelled', '承認済みの経費申請が取り消されました',
      '承認済みの経費申請が取り消されました。理由：' || v_reason, '/expenses', false);
    perform private.enqueue_mail(v.applicant_id, 'expense_cancelled', '承認済みの経費申請が取り消されました',
      '承認済みの経費申請が取り消されました。理由はサイト内の通知で確認してください。', '/notifications');
  end if;
end $$;

-- #14 徴収依頼の編集：送金報告のあとは金額を変えられない。内容を変えたら、すでに対象の会員全員に知らせる ----
create or replace function public.update_collection(p_id uuid, p_purpose uuid, p_date date, p_amount integer, p_remit_to text, p_note text, p_users uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.collection_requests; v_before uuid[]; v_changed boolean; u uuid;
begin
  v := private.lock_collection(p_id);
  perform private.assert_no_confirmed(p_id);
  if p_purpose <> v.purpose_id then perform private.require_category(p_purpose, 'collection_purpose'); end if;
  if coalesce(cardinality(p_users), 0) = 0 then perform private.fail('対象者を1人以上選んでください'); end if;
  if private.clean(p_remit_to) is null then perform private.fail('送金先を入力してください'); end if;
  if p_amount <> v.amount_per_person
     and exists (select 1 from public.collection_members where collection_request_id = p_id and status <> 'unpaid') then
    perform private.fail('送金報告済みの会員がいるため、1人あたりの金額は変えられません');
  end if;
  if exists (select 1 from public.collection_members where collection_request_id = p_id and user_id <> all (p_users) and status <> 'unpaid') then
    perform private.fail('送金報告済みの会員は対象から外せません。先に未払いに戻してください');
  end if;
  if exists (select 1 from public.collection_members m join public.accounting_transactions t on t.collection_member_id = m.id
             where m.collection_request_id = p_id and m.user_id <> all (p_users)) then
    perform private.fail('会計台帳に記録がある会員は対象から外せません');
  end if;
  select coalesce(array_agg(user_id), '{}') into v_before from public.collection_members where collection_request_id = p_id and user_id = any (p_users);
  v_changed := p_purpose <> v.purpose_id or p_date <> v.activity_date or p_amount <> v.amount_per_person
    or private.clean(p_remit_to) is distinct from v.remit_to or private.clean(p_note) is distinct from v.note;
  delete from public.collection_members where collection_request_id = p_id and user_id <> all (p_users);
  update public.collection_requests set purpose_id = p_purpose, activity_date = p_date, amount_per_person = p_amount,
    remit_to = private.clean(p_remit_to), note = private.clean(p_note), updated_at = now() where id = p_id;
  perform private.add_collection_members(p_id, p_users);
  if v_changed then
    foreach u in array v_before loop
      perform private.notify(u, 'collection_updated', '徴収依頼の内容が変更されました', '徴収依頼の内容（金額・送金先など）が変更されました。もう一度確認してください。', '/collections', true);
    end loop;
  end if;
  perform private.write_audit_log(v_uid, 'collection.update', 'collection_requests', p_id::text,
    jsonb_build_object('activity_date', v.activity_date, 'amount_per_person', v.amount_per_person),
    jsonb_build_object('activity_date', p_date, 'amount_per_person', p_amount, 'members', cardinality(p_users)));
end $$;

-- #27 会計担当者が直せるのは一般会員の通知先だけ。会計担当者と管理者の通知先は管理者が直す -----------
create or replace function public.set_member_notify_email(p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer();
begin
  if exists (select 1 from public.user_roles where user_id = p_user and role <> 'member') and not public.is_admin() then
    perform private.fail('会計担当者と管理者の通知先を直せるのは管理者だけです');
  end if;
  perform private.apply_notify_email(v_uid, p_user, p_email);
end $$;

-- #28 退会で権限が一般会員に戻るときは、「権限の変更」としてほかの管理者に知らせる ------------------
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

-- #28・#12 認証アプリの登録・削除・管理者による解除を操作履歴に残し、削除と解除は本人にメールで知らせる ----
-- 登録と削除は Supabase Auth で行うので、成功したあとにサーバーが呼ぶ（会員が自分で偽の記録を書けないように service_role だけ）
create function public.log_mfa_change(p_actor uuid, p_user uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('enroll', 'remove', 'reset') then perform private.fail('種類が正しくありません'); end if;
  perform private.write_audit_log(p_actor, 'mfa.' || p_kind, 'profiles', p_user::text);
  if p_kind = 'remove' then
    perform private.enqueue_mail(p_user, 'mfa_removed', '認証アプリの登録を外しました',
      '二段階認証の認証アプリの登録が外されました。心当たりがない場合は、すぐに管理者に連絡してください。', '/mypage/mfa');
  elsif p_kind = 'reset' then
    perform private.notify(p_user, 'mfa_removed', '認証アプリの登録が解除されました',
      '管理者が、あなたの認証アプリ（二段階認証）の登録を解除しました。会計管理画面を開くと、登録し直す画面になります。心当たりがない場合は、すぐに管理者に連絡してください。', '/mypage/mfa', true);
  end if;
end $$;

-- 管理者（aal2）が、ほかの会員の認証アプリの登録を解除してよいかを確かめる。解除そのものは、このあとサーバーが Auth の管理 API で行う
create function public.assert_can_reset_mfa(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin();
begin
  if p_user = v_uid then perform private.fail('自分の登録は、マイページの「二段階認証の設定」から外してください'); end if;
  if not exists (select 1 from public.profiles where id = p_user and status <> 'withdrawn') then perform private.fail('会員が見つかりません'); end if;
  perform private.enforce_rate_limit(v_uid, 'mfa.reset', 10);
end $$;

-- 権限 ---------------------------------------------------------------------
revoke execute on function public.purge_old_emails(), public.list_failed_emails(), public.log_mfa_change(uuid, uuid, text),
  public.assert_can_reset_mfa(uuid) from public, anon, authenticated;
grant execute on function public.list_failed_emails(), public.assert_can_reset_mfa(uuid) to authenticated;
grant execute on function public.purge_old_emails(), public.log_mfa_change(uuid, uuid, text) to service_role;
revoke all on private.dev_flags from public, anon, authenticated;
