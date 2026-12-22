-- 性能測定：主な画面の問い合わせと DB 関数の実行時間（5回の中央値）。perf_seed.sql を入れた手元の DB で実行する。
-- 画面と同じように、ログインした会員（authenticated・RLS あり）として実行する。結果の見方は docs/performance.md
--
--   docker exec -i supabase_db_rohingya-kaikei psql -U postgres -v ON_ERROR_STOP=1 < supabase/snippets/perf_measure.sql
\set ON_ERROR_STOP on
begin;
create function pg_temp.measure(p_label text, p_user uuid, p_aal text, p_sql text) returns table (label text, median_ms numeric, max_ms numeric, rows bigint)
language plpgsql as $$
declare t timestamptz; v_ms numeric[] := '{}'; v_rows bigint; k integer;
begin
  for k in 1..6 loop
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
    t := clock_timestamp();
    -- 行をすべて文字列にして、すべての列を計算させる
    execute 'select count(*) from (select length(s::text) l from (' || p_sql || ') s) x where l >= 0' into v_rows;
    if k > 1 then v_ms := v_ms || round(extract(epoch from clock_timestamp() - t)::numeric * 1000, 1); end if; -- 1回目はキャッシュを温めるだけ
    perform set_config('role', 'postgres', true);
  end loop;
  return query select p_label, (select percentile_cont(0.5) within group (order by m)::numeric from unnest(v_ms) m), (select max(m) from unnest(v_ms) m), v_rows;
end $$;

create temp table ids as select
  '00000000-0000-4000-8000-000000000003'::uuid as treasurer, '00000000-0000-4000-8000-000000000004'::uuid as admin,
  (select id from public.profiles where login_email = 'perf-30@keio.jp') as member,
  (select id from public.collection_requests order by activity_date desc limit 1) as col,
  (select id from public.expense_requests where status = 'paid' order by used_on desc limit 1) as req;
grant select on ids to public;

-- 台帳の一覧（lib/ledger.ts の TXN_COLUMNS と同じものを結合する）
create temp table q (label text, who text, sql text);
insert into q values
  ('会計報告：年度（現金）', 'treasurer', $$select public.report_summary('2025-04-01', '2026-03-01', 'cash')$$),
  ('会計報告：年度（活動）', 'treasurer', $$select public.report_summary('2025-04-01', '2026-03-01', 'activity')$$),
  ('会計報告：任意期間 5年（現金）', 'treasurer', $$select public.report_summary('2022-01-01', '2026-12-01', 'cash')$$),
  ('会計報告：任意期間 5年（活動）', 'treasurer', $$select public.report_summary('2022-01-01', '2026-12-01', 'activity')$$),
  ('会計報告の詳細：年度（現金）', 'treasurer', $$select public.report_details('2025-04-01', '2026-03-01', 'cash')$$),
  ('会計報告の詳細：年度（活動）', 'treasurer', $$select public.report_details('2025-04-01', '2026-03-01', 'activity')$$),
  ('会計報告の詳細：任意期間 5年（現金）', 'treasurer', $$select public.report_details('2022-01-01', '2026-12-01', 'cash')$$),
  ('年次グラフ：5年度', 'treasurer', $$select public.report_yearly(2026, 5, 'cash')$$),
  ('概要：今年度の集計', 'treasurer', $$select public.report_summary('2026-04-01', '2027-03-01', 'cash')$$),
  ('概要・徴収一覧：collection_stats（全件）', 'treasurer', $$select * from public.collection_stats() order by activity_date desc, created_at desc, id limit 31$$),
  ('徴収の詳細：collection_stats（1件）', 'treasurer', $$select * from public.collection_stats() where id = (select col from ids)$$),
  ('徴収の詳細：対象者', 'treasurer', $$select m.*, p.full_name, p.status from public.collection_members m join public.profiles p on p.id = m.user_id where m.collection_request_id = (select col from ids)$$),
  ('台帳：1ページ目', 'treasurer', $$
    select t.id, t.direction, t.amount, t.signed_amount, t.txn_date, t.activity_date, t.source, t.reason, t.reverses_id, t.created_at, t.expense_request_id, t.collection_request_id,
      c.name, a.full_name, i.title, i.note, x.id, x.title, x.note, x.receipt_path, ap.full_name, mp.full_name
    from public.accounting_transactions t
    left join public.categories c on c.id = t.category_id left join public.profiles a on a.id = t.created_by
    left join public.income_records i on i.id = t.income_record_id left join public.manual_expenses x on x.id = t.manual_expense_id
    left join public.expense_requests e on e.id = t.expense_request_id left join public.profiles ap on ap.id = e.applicant_id
    left join public.collection_members m on m.id = t.collection_member_id left join public.profiles mp on mp.id = m.user_id
    order by t.txn_date desc, t.created_at desc, t.id limit 31$$),
  ('台帳：500ページ目', 'treasurer', $$
    select t.id, c.name, a.full_name, i.title, x.title, ap.full_name, mp.full_name
    from public.accounting_transactions t
    left join public.categories c on c.id = t.category_id left join public.profiles a on a.id = t.created_by
    left join public.income_records i on i.id = t.income_record_id left join public.manual_expenses x on x.id = t.manual_expense_id
    left join public.expense_requests e on e.id = t.expense_request_id left join public.profiles ap on ap.id = e.applicant_id
    left join public.collection_members m on m.id = t.collection_member_id left join public.profiles mp on mp.id = m.user_id
    order by t.txn_date desc, t.created_at desc, t.id limit 31 offset 14970$$),
  ('台帳：月で絞り込み・収入だけ', 'treasurer', $$
    select t.id, c.name from public.accounting_transactions t left join public.categories c on c.id = t.category_id
    where t.direction = 'income' and t.txn_date >= '2025-06-01' and t.txn_date < '2025-07-01' order by t.txn_date desc, t.created_at desc, t.id limit 31$$),
  ('経費申請の一覧（会計）：1ページ目', 'treasurer', $$
    select r.id, r.used_on, r.requested_amount, r.approved_amount, r.status, p.full_name, c.name from public.expense_requests r
    join public.profiles p on p.id = r.applicant_id left join public.categories c on c.id = r.expense_type_id
    where r.deleted_at is null and r.submitted_at is not null order by r.last_submitted_at desc, r.id limit 31$$),
  ('経費申請の一覧（会計）：確認待ちだけ', 'treasurer', $$
    select r.id, p.full_name from public.expense_requests r join public.profiles p on p.id = r.applicant_id
    where r.deleted_at is null and r.status in ('submitted', 'reviewing') and r.submitted_at is not null order by r.last_submitted_at desc, r.id limit 31$$),
  ('経費申請の一覧（会計）：氏名で検索', 'treasurer', $$
    select r.id, p.full_name from public.expense_requests r join public.profiles p on p.id = r.applicant_id
    where r.deleted_at is null and p.full_name ilike '%会員3%' and r.submitted_at is not null order by r.last_submitted_at desc, r.id limit 31$$),
  ('概要：確認待ちの件数', 'treasurer', $$select count(*) from public.expense_requests where status in ('submitted', 'reviewing') and deleted_at is null$$),
  ('会員一覧：1ページ目', 'treasurer', $$
    select p.id, p.full_name, p.grade, p.cohort, p.status, r.role, b.account_last4 from public.profiles p
    left join public.user_roles r on r.user_id = p.id left join public.bank_accounts b on b.user_id = p.id
    order by p.status, p.full_name, p.id limit 31$$),
  ('操作履歴：1ページ目', 'admin', $$select l.*, p.full_name from public.audit_logs l left join public.profiles p on p.id = l.actor_id order by l.id desc limit 31$$),
  ('操作履歴：100ページ目', 'admin', $$select l.*, p.full_name from public.audit_logs l left join public.profiles p on p.id = l.actor_id order by l.id desc limit 31 offset 2970$$),
  ('操作履歴：操作の種類で絞り込み', 'admin', $$select l.*, p.full_name from public.audit_logs l left join public.profiles p on p.id = l.actor_id where l.action = 'expense.payment' order by l.id desc limit 31$$),
  ('操作履歴：氏名で絞り込み', 'admin', $$select l.*, p.full_name from public.audit_logs l join public.profiles p on p.id = l.actor_id where p.full_name ilike '%会員30%' order by l.id desc limit 31$$),
  ('操作履歴：期間で絞り込み', 'admin', $$select l.*, p.full_name from public.audit_logs l left join public.profiles p on p.id = l.actor_id
    where l.created_at >= '2024-05-01T00:00:00+09:00' and l.created_at <= '2024-05-31T23:59:59.999+09:00' order by l.id desc limit 31$$),
  ('画像の設定：保管期間を過ぎた画像', 'admin', $$select * from public.list_expired_images()$$),
  ('画像の設定：保存先から外せる画像', 'admin', $$select * from public.list_archivable_images()$$),
  ('送れなかったメール', 'treasurer', $$select * from public.list_failed_emails()$$),
  ('通知（会員）：1ページ目', 'member', $$select id, title, body, link, read_at, created_at from public.notifications order by created_at desc, id limit 31$$),
  ('通知（会員）：未読の件数', 'member', $$select count(*) from public.notifications where read_at is null$$),
  ('会員ホーム：自分の申請', 'member', $$select r.id, c.name from public.expense_requests r left join public.categories c on c.id = r.expense_type_id
    where r.applicant_id = (select member from ids) and r.status <> 'withdrawn' and r.deleted_at is null order by r.updated_at desc limit 3$$),
  ('会員ホーム：未払いの徴収', 'member', $$select m.id, c.amount_per_person from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id
    where m.user_id = (select member from ids) and m.status = 'unpaid' and c.deleted_at is null$$),
  ('会員：自分の徴収の一覧', 'member', $$select m.id, m.status, c.activity_date, c.amount_per_person from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id
    where m.user_id = (select member from ids) and c.deleted_at is null order by m.created_at desc limit 200$$),
  ('会員：自分の申請の一覧', 'member', $$select r.id, r.used_on, r.status from public.expense_requests r where r.applicant_id = (select member from ids) and r.deleted_at is null order by r.created_at desc, r.id limit 31$$),
  ('会員：申請の振込済み額', 'member', $$select * from public.expense_paid_totals(array(select id from public.expense_requests where applicant_id = (select member from ids) and deleted_at is null order by created_at desc limit 30))$$),
  ('お知らせの一覧（会員）', 'member', $$select id, title, created_at from public.notices where importance = 'normal' order by created_at desc limit 31$$);

select m.* from q, lateral pg_temp.measure(q.label, case q.who when 'treasurer' then (select treasurer from ids) when 'admin' then (select admin from ids) else (select member from ids) end, 'aal2', q.sql) m;
rollback;
