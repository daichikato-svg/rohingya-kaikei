-- お知らせ・通知の既読・メール送信待ち・画像の整理

create function public.save_notice(p_id uuid, p_title text, p_body text, p_importance public.notice_importance) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_old public.notices; v_id uuid := p_id; v_user uuid;
begin
  if private.clean(p_title) is null or private.clean(p_body) is null then perform private.fail('タイトルと本文を入力してください'); end if;
  if p_id is null then
    insert into public.notices (title, body, importance, author_id, author_name)
    select private.clean(p_title), private.clean(p_body), p_importance, v_uid, full_name from public.profiles where id = v_uid returning id into v_id;
  else
    select * into v_old from public.notices where id = p_id and deleted_at is null for update;
    if v_old.id is null then perform private.fail('お知らせが見つかりません'); end if;
    update public.notices set title = private.clean(p_title), body = private.clean(p_body), importance = p_importance, updated_at = now() where id = p_id;
  end if;
  perform private.write_audit_log(v_uid, case when p_id is null then 'notice.create' else 'notice.update' end, 'notices', v_id::text,
    case when p_id is null then null else jsonb_build_object('title', v_old.title, 'importance', v_old.importance) end,
    jsonb_build_object('title', private.clean(p_title), 'importance', p_importance));
  -- 重要なお知らせになったときだけ全会員に知らせる（重要なものを直しても再送しない）
  if p_importance = 'important' and v_old.importance is distinct from 'important' then
    for v_user in select id from public.profiles where status = 'active' loop
      perform private.notify(v_user, 'notice_important', '重要なお知らせ：' || private.clean(p_title), '重要なお知らせが投稿されました。アプリで内容を確認してください。', '/notices/' || v_id, true);
    end loop;
  end if;
  return v_id;
end $$;

create function public.delete_notice(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_title text;
begin
  update public.notices set deleted_at = now() where id = p_id and deleted_at is null returning title into v_title;
  if v_title is null then perform private.fail('お知らせが見つかりません'); end if;
  perform private.write_audit_log(v_uid, 'notice.delete', 'notices', p_id::text, jsonb_build_object('title', v_title));
end $$;

create function public.mark_notifications_read(p_id uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member();
begin
  update public.notifications set read_at = now() where user_id = v_uid and read_at is null and (p_id is null or id = p_id);
end $$;

-- 送信待ちメールを取り出す。同時に動いても同じメールを2回送らない。10分以上「送信中」のものは拾い直す
-- 5回目の送信中に処理が止まったものは、拾い直さずに「失敗」にする（「送信中」のまま残り続けないように）
create function public.claim_emails(p_limit integer) returns setof public.email_outbox
language plpgsql security definer set search_path = '' as $$
begin
  update public.email_outbox set status = 'failed', last_error = coalesce(last_error, '送信中に処理が止まりました')
  where status = 'sending' and claimed_at < now() - interval '10 minutes' and attempts >= 5;
  return query
    update public.email_outbox o set status = 'sending', claimed_at = now(), attempts = o.attempts + 1
    where o.id in (
      select id from public.email_outbox
      where (status = 'pending' or (status = 'sending' and claimed_at < now() - interval '10 minutes')) and attempts < 5
      order by created_at limit p_limit for update skip locked)
    returning o.*;
end $$;

create function public.finish_email(p_id uuid, p_status text, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.email_outbox set
    status = case when p_status = 'error' then case when attempts >= 5 then 'failed' else 'pending' end else p_status end,
    last_error = left(p_error, 300),
    sent_at = case when p_status = 'sent' then now() end
  where id = p_id
$$;

-- 保管期間（会計年度の終了後 receipt_retention_years 年）を過ぎた画像
create function private.expired_images() returns table (bucket text, path text, kind text, label text, base_date date)
language sql stable security definer set search_path = '' as $$
  select i.* from (
    select 'receipts'::text, e.storage_path, 'receipt'::text, '経費の領収書（' || p.full_name || '）', coalesce(r.used_on, r.created_at::date)
    from public.expense_receipts e join public.expense_requests r on r.id = e.request_id join public.profiles p on p.id = r.applicant_id where e.purged_at is null
    union all
    select 'payment-proofs', m.report_attachment_path, 'proof', '送金報告の画像（' || p.full_name || '）', c.activity_date
    from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id join public.profiles p on p.id = m.user_id
    where m.report_attachment_path is not null and m.attachment_purged_at is null
    union all
    select 'manual-receipts', x.receipt_path, 'manual', '手動支出の領収書（' || x.title || '）', x.paid_on
    from public.manual_expenses x where x.receipt_path is not null and x.receipt_purged_at is null
  ) i (bucket, path, kind, label, base_date)
  where public.fiscal_year_end(public.fiscal_year_of(i.base_date))
        + make_interval(years => (select receipt_retention_years from public.app_settings where id = 1)) < private.today()
$$;

create function public.list_expired_images() returns table (bucket text, path text, kind text, label text, base_date date)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select * from private.expired_images() e order by e.base_date limit 500;
end $$;

-- Storage から消した後に呼ぶ。期間を過ぎていない画像は印を付けられない
create function public.mark_images_purged(p_paths text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin(); v_paths text[];
begin
  select array_agg(path) into v_paths from private.expired_images() where path = any (p_paths);
  if v_paths is null then return 0; end if;
  update public.expense_receipts set purged_at = now() where storage_path = any (v_paths);
  update public.collection_members set attachment_purged_at = now() where report_attachment_path = any (v_paths);
  update public.manual_expenses set receipt_purged_at = now() where receipt_path = any (v_paths);
  perform private.write_audit_log(v_uid, 'images.purge', 'storage', null, null, jsonb_build_object('count', cardinality(v_paths)));
  return cardinality(v_paths);
end $$;
