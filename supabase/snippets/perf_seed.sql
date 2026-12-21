-- 性能測定用の架空データ（5年分）。手元の Supabase でだけ使う。本番・dev（クラウド）では絶対に実行しない。
-- seed.sql を入れた DB（private.dev_flags に目印がある）でなければ止まる。測り方と結果は docs/performance.md
--
--   npx supabase db reset
--   docker exec -i supabase_db_rohingya-kaikei psql -U postgres -v ON_ERROR_STOP=1 < supabase/snippets/perf_seed.sql
--
-- 量の目安（2022年1月〜2026年12月）：会員60人（うち退会8人）、経費申請 年1,200件、徴収依頼 年30件×50人、
-- 手動の収入・支出 年300件ずつ、台帳 年3,500件ほど、通知は直近1年分（それより古いものは1年で消えるため）、操作履歴 年1万件
-- 状態の変更を DB 関数で1件ずつ行うと時間がかかるので、表に直接入れる（金額と台帳のつながりは DB 関数と同じ形にそろえる）
\set ON_ERROR_STOP on
begin;
do $$ begin
  if not exists (select 1 from private.dev_flags where name = 'allow_password_signup') then
    raise exception 'このファイルは手元の Supabase（seed.sql を入れた DB）でだけ実行できます';
  end if;
  if exists (select 1 from public.accounting_transactions) then
    raise exception '台帳が空の DB（npx supabase db reset の直後）で実行してください';
  end if;
end $$;
select setseed(0.5);
create temp table cfg as select '00000000-0000-4000-8000-000000000003'::uuid as treasurer, '2022-01-01'::date as d0, 1815 as days;

-- 会員 60人 -----------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'authenticated', 'authenticated',
  'perf-' || i || '@keio.jp', now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', '架空 会員' || i), now(), now()
from generate_series(1, 60) i;
create temp table pm as select id, row_number() over (order by id) as n from public.profiles where login_email like 'perf-%';
update public.profiles set status = 'withdrawn', grade = '4年', cohort = '2021' where id in (select id from pm where n <= 8);
update public.profiles p set grade = (1 + pm.n % 4) || '年', cohort = (2022 + pm.n % 4)::text from pm where pm.id = p.id and pm.n > 8;
insert into public.bank_accounts (user_id, ciphertext, key_version, account_last4)
select id, repeat('A', 60), 1, lpad((n * 37 % 10000)::text, 4, '0') from pm where n > 8;
create temp table active as select id, row_number() over (order by id) - 1 as k from pm where n > 8;

-- 経費申請 年1,200件 -------------------------------------------------------------------
create temp table et as select id, row_number() over (order by sort_order) - 1 as k from public.categories where kind = 'expense_type';
create temp table req as
select gen_random_uuid() as id, (select id from active where k = floor(r1 * 52)) as applicant, (select id from et where k = floor(r2 * 2)) as type,
  (select d0 from cfg) + floor(r3 * (select days from cfg))::int as used_on, 500 + floor(r4 * 30000)::int as requested, r5, r6
from (select random() r1, random() r2, random() r3, random() r4, random() r5, random() r6 from generate_series(1, 6000)) s;
insert into public.expense_requests (id, applicant_id, expense_type_id, used_on, project_name, content, requested_amount, approved_amount, status,
  submitted_at, last_submitted_at, approved_at, approved_by, created_at, updated_at)
select id, applicant, type, used_on, '架空のプロジェクト', '架空の内容', requested,
  case when r5 < 0.93 then case when r6 < 0.9 then requested else greatest(1, requested / 2) end end,
  case when r5 < 0.90 then 'paid' when r5 < 0.93 then 'approved' when r5 < 0.95 then 'submitted' when r5 < 0.97 then 'returned' when r5 < 0.985 then 'draft' else 'withdrawn' end::public.expense_status,
  case when r5 < 0.985 then (used_on + 3)::timestamptz end, case when r5 < 0.985 then (used_on + 3)::timestamptz end,
  case when r5 < 0.93 then (used_on + 7)::timestamptz end, case when r5 < 0.93 then (select treasurer from cfg) end, used_on::timestamptz, (used_on + 7)::timestamptz
from req;
insert into public.expense_request_revisions (request_id, revision_no, snapshot, created_by, created_at)
select id, 1, jsonb_build_object('used_on', used_on, 'requested_amount', requested, 'receipts', '[]'::jsonb), applicant, (used_on + 3)::timestamptz from req where r5 < 0.985;
insert into public.expense_status_events (request_id, from_status, to_status, actor_id, created_at)
select id, 'draft'::public.expense_status, 'submitted'::public.expense_status, applicant, (used_on + 3)::timestamptz from req where r5 < 0.985
union all select id, 'submitted', 'approved', (select treasurer from cfg), (used_on + 7)::timestamptz from req where r5 < 0.93
union all select id, 'approved', 'paid', (select treasurer from cfg), (used_on + 10)::timestamptz from req where r5 < 0.90;
-- 画像は週1回のバックアップで B2 に送ってある（backed_up_at）ものとする
insert into public.expense_receipts (request_id, storage_path, mime_type, size_bytes, original_name, uploaded_by, created_at, backed_up_at)
select id, applicant || '/' || id || '/receipt.jpg', 'image/jpeg', 300000, 'receipt.jpg', applicant, used_on::timestamptz, (used_on + 7)::timestamptz from req;
-- 振込：振込済みは1回（8割）か2回、振込待ちは一部だけ振り込んだものもある
create temp table pay as
select gen_random_uuid() as id, r.id as request, r.used_on + 10 as paid_on,
  case when x.k = 1 and (r.r6 * 10)::int % 5 = 0 then e.approved_amount / 2 when x.k = 2 then e.approved_amount - e.approved_amount / 2 else e.approved_amount end as amount,
  r.type, r.used_on, x.k
from req r join public.expense_requests e on e.id = r.id
cross join lateral (select generate_series(1, case when (r.r6 * 10)::int % 5 = 0 then 2 else 1 end) as k) x
where r.r5 < 0.90 or (r.r5 < 0.93 and x.k = 1 and (r.r6 * 10)::int % 5 = 0);
insert into public.expense_payments (id, request_id, paid_on, amount, recorded_by, idempotency_key, created_at)
select id, request, paid_on, amount, (select treasurer from cfg), 'perf-pay-' || id, paid_on::timestamptz from pay;
insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, expense_request_id, expense_payment_id, idempotency_key, created_by, created_at)
select 'expense', amount, paid_on, used_on, 'expense_payment', type, request, id, 'payment:' || id, (select treasurer from cfg), paid_on::timestamptz from pay;

-- 手動の収入・支出 年300件ずつ --------------------------------------------------------------
create temp table man as
select gen_random_uuid() as id, case when i % 2 = 0 then 'income' else 'expense' end::public.txn_direction as dir,
  (select d0 from cfg) + floor(random() * (select days from cfg))::int as d, 1000 + floor(random() * 100000)::int as amount, random() as r
from generate_series(1, 3000) i;
insert into public.income_records (id, category_id, title, received_on, amount, created_by, created_at)
select m.id, (select id from public.categories where kind = 'income' order by sort_order offset floor(m.r * 5) limit 1), '架空の収入', d, amount, (select treasurer from cfg), d::timestamptz
from man m where dir = 'income';
insert into public.manual_expenses (id, category_id, title, paid_on, amount, receipt_path, receipt_backed_up_at, created_by, created_at)
select m.id, (select id from public.categories where kind = 'manual_expense' order by sort_order offset floor(m.r * 4) limit 1), '架空の支出', d, amount,
  case when m.r < 0.7 then m.id || '/receipt.jpg' end, case when m.r < 0.7 then (d + 7)::timestamptz end, (select treasurer from cfg), d::timestamptz
from man m where dir = 'expense';
insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, income_record_id, manual_expense_id, idempotency_key, created_by, created_at)
select m.dir, m.amount, m.d, m.d, case m.dir when 'income' then 'manual_income' else 'manual_expense' end::public.txn_source,
  coalesce(i.category_id, x.category_id), i.id, x.id, 'manual:perf-' || m.id, (select treasurer from cfg), m.d::timestamptz
from man m left join public.income_records i on i.id = m.id left join public.manual_expenses x on x.id = m.id;

-- 徴収 年30件×約50人（9割が入金確認済み、残りは未払いか送金報告済み） ------------------------------------
create temp table col as
select gen_random_uuid() as id, (select d0 from cfg) + (i * (select days from cfg) / 150) as d, case when i % 5 = 0 then 1000 else 500 end as amount
from generate_series(1, 150) i;
insert into public.collection_requests (id, purpose_id, activity_date, amount_per_person, remit_to, idempotency_key, created_by, created_at)
select id, (select id from public.categories where kind = 'collection_purpose' and name = '館林訪問'), d, amount, '架空の送金先', 'perf-col-' || id, (select treasurer from cfg), (d - 14)::timestamptz from col;
create temp table cm as
select gen_random_uuid() as id, c.id as col, c.d, c.amount, a.id as user_id, random() as r
from col c join active a on a.k < 50;
-- 送金報告の半分に画像（振込の画面の写真など）が付いている
insert into public.collection_members (id, collection_request_id, user_id, status, reported_at, reported_paid_on, payment_method, confirmed_at, confirmed_by, created_at,
  report_attachment_path, attachment_backed_up_at)
select id, col, user_id, case when r < 0.9 then 'confirmed' when r < 0.95 then 'reported' else 'unpaid' end::public.collection_member_status,
  case when r < 0.95 then (d - 3)::timestamptz end, case when r < 0.95 then d - 3 end, case when r < 0.95 then 'app'::public.payment_method end,
  case when r < 0.9 then (d - 1)::timestamptz end, case when r < 0.9 then (select treasurer from cfg) end, (d - 14)::timestamptz,
  case when r < 0.475 then user_id || '/' || id || '/proof.jpg' end, case when r < 0.475 then (d + 7)::timestamptz end
from cm;
insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, collection_request_id, collection_member_id, generation, idempotency_key, created_by, created_at)
select 'income', amount, d - 1, d, 'collection', (select id from public.categories where kind = 'collection_purpose' and name = '館林訪問'), col, id, 1,
  'collection:' || id || ':1', (select treasurer from cfg), (d - 1)::timestamptz
from cm where r < 0.9;

-- 取消・訂正（台帳の1%）。元の取引と同じ日付で記録する --------------------------------------------
insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, income_record_id, manual_expense_id,
  expense_request_id, expense_payment_id, collection_request_id, collection_member_id, generation, reverses_id, reason, idempotency_key, created_by, created_at)
select t.direction, t.amount, t.txn_date, t.activity_date, s.src, t.category_id, t.income_record_id, t.manual_expense_id,
  t.expense_request_id, t.expense_payment_id, t.collection_request_id, t.collection_member_id, t.generation, t.id, '架空の訂正', s.src || ':' || t.id, t.created_by, t.created_at + interval '1 day'
from public.accounting_transactions t cross join (values ('reversal'::public.txn_source), ('correction'::public.txn_source)) s(src)
where t.source in ('manual_income', 'manual_expense') and ('x' || substr(md5(t.id::text), 1, 8))::bit(32)::int % 100 = 0;

insert into public.opening_balances (fiscal_year, amount, note, set_by) values (2021, 500000, '架空の期首残高', (select treasurer from cfg));

-- お知らせ・通知（直近1年）・操作履歴・メールの送信記録（直近90日） -----------------------------------------
insert into public.notices (title, body, importance, author_id, author_name, created_at, updated_at)
select '架空のお知らせ' || i, '架空の本文', case when i % 10 = 0 then 'important' else 'normal' end::public.notice_importance,
  (select treasurer from cfg), '会計 一郎', (select d0 from cfg)::timestamptz + i * interval '9 days', (select d0 from cfg)::timestamptz + i * interval '9 days'
from generate_series(1, 200) i;
insert into public.notifications (user_id, type, title, body, link, read_at, created_at)
select a.id, 'collection_created', '架空の通知', '架空の本文', '/collections', case when g < 380 then now() end, now() - (g * interval '22 hours')
from active a cross join generate_series(1, 400) g;
insert into public.audit_logs (actor_id, action, target_table, target_id, after, created_at)
select (select id from active where k = i % 52), (array['auth.login', 'expense.submit', 'expense.approve', 'expense.payment', 'collection.report', 'collection.confirm', 'ledger.income'])[1 + i % 7],
  'profiles', null, '{}'::jsonb, (select d0 from cfg)::timestamptz + i * interval '52 minutes'
from generate_series(1, 50000) i;
insert into public.email_outbox (user_id, to_address, template, payload, status, attempts, created_at, sent_at)
select a.id, 'perf@example.com', 'collection_created', '{}'::jsonb, case when g = 1 then 'failed' else 'sent' end, 1, now() - (g * interval '1 day'), now() - (g * interval '1 day')
from active a cross join generate_series(1, 60) g;
commit;
analyze public.profiles, public.user_roles, public.bank_accounts, public.expense_requests, public.expense_request_revisions, public.expense_status_events,
  public.expense_receipts, public.expense_payments, public.income_records, public.manual_expenses, public.collection_requests, public.collection_members,
  public.accounting_transactions, public.notices, public.notifications, public.audit_logs, public.email_outbox;
select (select count(*) from public.profiles) as profiles, (select count(*) from public.expense_requests) as expenses, (select count(*) from public.accounting_transactions) as ledger,
  (select count(*) from public.collection_members) as collection_members, (select count(*) from public.notifications) as notifications, (select count(*) from public.audit_logs) as audit_logs;
