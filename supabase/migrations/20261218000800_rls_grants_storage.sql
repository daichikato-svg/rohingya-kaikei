-- RLS・権限・Storage。テーブルへの直接の書き込みは誰にも許可せず、変更はすべて関数を通す

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname in ('public') loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public;

-- 会計担当者として全会員のデータを読めるのは MFA を通した（aal2）セッションだけ
create function public.can_treasury() returns boolean language sql stable set search_path = '' as $$
  select public.is_treasurer() and public.has_aal2()
$$;
-- ポリシーどうしが参照し合って再帰しないように、関数で判定する
create function public.is_my_collection(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_member() and exists (select 1 from public.collection_members where collection_request_id = p_id and user_id = auth.uid())
$$;
create function public.is_live_collection(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.collection_requests where id = p_id and deleted_at is null)
$$;
create function public.is_my_expense(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_member() and exists (select 1 from public.expense_requests where id = p_id and applicant_id = auth.uid() and deleted_at is null)
$$;
-- 会員の下書きは会計担当者にも見せない
create function public.is_submitted_expense(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_requests where id = p_id and submitted_at is not null)
$$;
revoke execute on all functions in schema public from public, anon;

grant select on public.profiles, public.user_roles, public.app_settings, public.fiscal_year_rules, public.categories,
  public.expense_requests, public.expense_request_revisions, public.expense_status_events, public.expense_receipts, public.expense_payments,
  public.collection_requests, public.collection_members, public.income_records, public.manual_expenses, public.opening_balances,
  public.accounting_transactions, public.notices, public.notifications, public.audit_logs to authenticated;
-- 暗号文は reveal_bank_account からだけ取り出せる
grant select (user_id, key_version, account_last4, updated_at) on public.bank_accounts to authenticated;

create policy read on public.profiles for select to authenticated using ((id = (select auth.uid()) and (select public.is_active_member())) or (select public.can_treasury()));
create policy read on public.user_roles for select to authenticated using ((user_id = (select auth.uid()) and (select public.is_active_member())) or (select public.can_treasury()));
create policy read on public.bank_accounts for select to authenticated using ((user_id = (select auth.uid()) and (select public.is_active_member())) or (select public.can_treasury()));
create policy read on public.app_settings for select to authenticated using ((select public.is_active_member()));
create policy read on public.fiscal_year_rules for select to authenticated using ((select public.is_active_member()));
create policy read on public.categories for select to authenticated using ((select public.is_active_member()));

create policy read on public.expense_requests for select to authenticated using (
  (applicant_id = (select auth.uid()) and deleted_at is null and (select public.is_active_member()))
  or (submitted_at is not null and (select public.can_treasury())));
create policy read on public.expense_request_revisions for select to authenticated using (public.is_my_expense(request_id) or (select public.can_treasury()));
create policy read on public.expense_status_events for select to authenticated using (public.is_my_expense(request_id) or ((select public.can_treasury()) and public.is_submitted_expense(request_id)));
create policy read on public.expense_receipts for select to authenticated using (public.is_my_expense(request_id) or ((select public.can_treasury()) and public.is_submitted_expense(request_id)));
create policy read on public.expense_payments for select to authenticated using (public.is_my_expense(request_id) or (select public.can_treasury()));

create policy read on public.collection_requests for select to authenticated using (
  (deleted_at is null and public.is_my_collection(id)) or (select public.can_treasury()));
create policy read on public.collection_members for select to authenticated using (
  (user_id = (select auth.uid()) and (select public.is_active_member()) and public.is_live_collection(collection_request_id)) or (select public.can_treasury()));

create policy read on public.income_records for select to authenticated using ((select public.can_treasury()));
create policy read on public.manual_expenses for select to authenticated using ((select public.can_treasury()));
create policy read on public.opening_balances for select to authenticated using ((select public.can_treasury()));
create policy read on public.accounting_transactions for select to authenticated using ((select public.can_treasury()));

create policy read on public.notices for select to authenticated using (deleted_at is null and (select public.is_active_member()));
create policy read on public.notifications for select to authenticated using (user_id = (select auth.uid()) and (select public.is_active_member()));
create policy read on public.audit_logs for select to authenticated using ((select public.is_admin()) and (select public.has_aal2()));
-- email_outbox と notify_email_changes はポリシーなし（service_role だけ）

grant execute on function
  public.is_active_member(), public.has_aal2(), public.is_treasurer(), public.is_admin(), public.can_treasury(),
  public.is_my_collection(uuid), public.is_live_collection(uuid), public.is_my_expense(uuid), public.is_submitted_expense(uuid),
  public.log_login(), public.update_my_profile(text, text, text), public.save_my_bank_account(text, smallint, text), public.reveal_bank_account(uuid),
  public.reset_my_notify_email(), public.set_member_notify_email(uuid, text),
  public.set_member_role(uuid, public.app_role), public.set_member_status(uuid, public.member_status), public.approve_login_email_change(uuid, text),
  public.fiscal_year_start(integer), public.fiscal_year_end(integer), public.fiscal_year_of(date),
  public.update_settings(boolean, smallint), public.save_category(uuid, public.category_kind, text, boolean, boolean), public.set_opening_balance(integer, integer, text),
  public.save_expense(uuid, uuid, date, text, text, integer, text), public.submit_expense(uuid), public.withdraw_expense(uuid), public.remove_receipt(uuid),
  public.review_expense(uuid), public.approve_expense(uuid, integer, text, integer), public.return_expense(uuid, text), public.delete_expense(uuid, text),
  public.change_approved_amount(uuid, integer, text), public.record_expense_payment(uuid, date, integer, text),
  public.create_collection(uuid, date, integer, text, text, uuid[], text), public.update_collection(uuid, uuid, date, integer, text, text, uuid[]), public.delete_collection(uuid),
  public.report_collection_payment(uuid, date, public.payment_method, text), public.confirm_collection_payment(uuid), public.return_collection_payment(uuid, text),
  public.create_manual_entry(public.txn_direction, uuid, text, date, integer, text, text), public.reverse_transaction(uuid, text), public.correct_transaction(uuid, integer, text),
  public.save_notice(uuid, text, text, public.notice_importance), public.delete_notice(uuid), public.mark_notifications_read(uuid),
  public.list_expired_images(), public.mark_images_purged(text[]),
  public.report_summary(date, date, text), public.report_yearly(integer, integer, text), public.report_details(date, date, text),
  public.collection_stats(), public.expense_paid_totals(uuid[]), public.expense_payment_history(uuid)
to authenticated;

-- サーバー（secret key）だけが使う関数
grant execute on function
  public.request_notify_email_change(uuid, text, text), public.confirm_notify_email_change(text), public.can_add_receipt(uuid, uuid), public.register_receipt(uuid, uuid, text, text, integer, text),
  public.can_attach_proof(uuid, uuid), public.register_proof(uuid, uuid, text), public.register_manual_receipt(uuid, uuid, text), public.is_registered_file(text, text),
  public.claim_emails(integer), public.finish_email(uuid, text, text)
to service_role;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- Storage（すべて非公開。アップロードはサーバーが発行した署名付きURLだけ、直接の書き込みポリシーは作らない）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('manual-receipts', 'manual-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

create policy "kaikei: read own or treasury" on storage.objects for select to authenticated using (
  (bucket_id in ('receipts', 'payment-proofs') and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_active_member()))
  or (bucket_id in ('payment-proofs', 'manual-receipts') and (select public.can_treasury()))
  -- 領収書は、提出された申請のものだけ（下書きは会計担当者に見せない。表の RLS と同じ）
  or (bucket_id = 'receipts' and (select public.can_treasury()) and case
        when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.is_submitted_expense(((storage.foldername(name))[2])::uuid) else false end));

-- 保存されたが登録されなかったファイル（アップロードの途中でタブを閉じた場合など）。
-- どの表にも載らないので保管期間の整理の対象にならず、個人情報が残り続けるため、1日以上たったものを管理者が消す
create function public.list_unregistered_files() returns table (bucket text, path text, uploaded_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select o.bucket_id::text, o.name, o.created_at from storage.objects o
    where o.bucket_id in ('receipts', 'payment-proofs', 'manual-receipts') and o.created_at < now() - interval '1 day'
      and not public.is_registered_file(case o.bucket_id when 'receipts' then 'receipt' when 'payment-proofs' then 'proof' else 'manual' end, o.name)
    order by o.created_at limit 500;
end $$;

-- Storage から消した後に呼ぶ（操作履歴に件数だけ残す）
create function public.log_unregistered_files_purged(p_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin();
begin
  if p_count is null or p_count <= 0 then return; end if;
  perform private.write_audit_log(v_uid, 'images.purge_unregistered', 'storage', null, null, jsonb_build_object('count', p_count));
end $$;

-- 上で全関数の権限を外した後に作った関数なので、ここでも未ログインから外す（Supabase の既定では anon にも付く）
revoke execute on function public.list_unregistered_files(), public.log_unregistered_files_purged(integer) from public, anon;
grant execute on function public.list_unregistered_files(), public.log_unregistered_files_purged(integer) to authenticated;
