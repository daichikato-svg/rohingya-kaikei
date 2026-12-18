-- 列挙型とテーブル。設計の説明は docs/db-design.md を参照。
-- 新しいオブジェクトは既定で誰にも公開せず、20261218000800 で必要なものだけ明示的に許可する。
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create schema if not exists private;
revoke all on schema private from public;
alter default privileges for role postgres in schema private revoke execute on functions from public;

create type public.member_status as enum ('active', 'suspended', 'withdrawn');
create type public.app_role as enum ('member', 'treasurer', 'admin');
create type public.expense_status as enum ('draft', 'submitted', 'reviewing', 'approved', 'paid', 'returned', 'withdrawn');
create type public.collection_member_status as enum ('unpaid', 'reported', 'confirmed');
create type public.payment_method as enum ('bank', 'cash', 'app');
create type public.category_kind as enum ('expense_type', 'income', 'manual_expense', 'collection_purpose');
create type public.txn_direction as enum ('income', 'expense');
create type public.txn_source as enum ('manual_income', 'collection', 'expense_payment', 'manual_expense', 'reversal', 'correction');
create type public.notice_importance as enum ('normal', 'important');

-- 会員と権限 ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null check (char_length(full_name) between 1 and 100),
  login_email text not null unique,
  notify_email text check (char_length(notify_email) <= 254),
  grade text check (char_length(grade) <= 20),
  cohort text check (char_length(cohort) <= 20),
  status public.member_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid primary key references public.profiles (id) on delete restrict,
  role public.app_role not null default 'member',
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now()
);

create table public.notify_email_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  new_email text not null check (char_length(new_email) <= 254),
  token_hash text not null unique,
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notify_email_changes (user_id);

-- 設定と区分 ---------------------------------------------------------------
create table public.app_settings (
  id smallint primary key default 1 check (id = 1),
  allow_self_approval boolean not null default true,
  expense_deadline_months smallint not null default 3 check (expense_deadline_months between 1 and 24),
  receipt_retention_years smallint not null default 3 check (receipt_retention_years between 1 and 20),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

-- 会計年度の開始月。年度 y は「effective_from_year <= y の最新の規則」に従って始まり、翌年度の開始の前日に終わる。
create table public.fiscal_year_rules (
  effective_from_year integer primary key,
  start_month smallint not null check (start_month between 1 and 12),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
insert into public.fiscal_year_rules (effective_from_year, start_month) values (2000, 4);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  kind public.category_kind not null,
  name text not null check (char_length(name) between 1 and 50),
  requires_project boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, name)
);
insert into public.categories (kind, name, requires_project, sort_order) values
  ('expense_type', '館林訪問の交通費', false, 1),
  ('expense_type', 'その他の経費', true, 2),
  ('income', '三田祭', false, 1),
  ('income', '七夕祭', false, 2),
  ('income', '渉外', false, 3),
  ('income', 'SAL', false, 4),
  ('income', 'その他', false, 5),
  ('manual_expense', '会場費', false, 1),
  ('manual_expense', '振込手数料', false, 2),
  ('manual_expense', '備品', false, 3),
  ('manual_expense', 'その他', false, 4),
  ('collection_purpose', '館林訪問', false, 1),
  ('collection_purpose', 'その他', false, 2);

-- 口座情報（暗号文だけを保存） ---------------------------------------------
create table public.bank_accounts (
  user_id uuid primary key references public.profiles (id) on delete restrict,
  ciphertext text not null check (char_length(ciphertext) between 40 and 4000),
  key_version smallint not null,
  account_last4 text not null check (account_last4 ~ '^[0-9]{1,4}$'),
  updated_at timestamptz not null default now()
);

-- 経費申請 -----------------------------------------------------------------
create table public.expense_requests (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references public.profiles (id),
  expense_type_id uuid not null references public.categories (id),
  used_on date,
  project_name text check (char_length(project_name) <= 100),
  content text check (char_length(content) <= 500),
  requested_amount integer check (requested_amount between 1 and 99999999),
  approved_amount integer check (approved_amount between 1 and 99999999),
  note text check (char_length(note) <= 1000),
  status public.expense_status not null default 'draft',
  is_overdue boolean not null default false,
  submitted_at timestamptz,
  last_submitted_at timestamptz, -- 差し戻し後に出し直した日時（一覧の並び順用。期限超過の判定は submitted_at）
  approved_at timestamptz,
  approved_by uuid references public.profiles (id),
  is_self_approved boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 下書き（と下書きからの取り下げ）だけは未入力を許す
  constraint expense_complete check (
    status in ('draft', 'withdrawn') or (used_on is not null and requested_amount is not null)),
  constraint expense_approved_amount check (
    (status in ('approved', 'paid')) = (approved_amount is not null)),
  constraint expense_approved_le_requested check (approved_amount <= requested_amount),
  constraint expense_deleted_before_approval check (
    deleted_at is null or status not in ('approved', 'paid'))
);
create index on public.expense_requests (applicant_id, created_at desc);
create index on public.expense_requests (status);
create index on public.expense_requests (used_on);

create table public.expense_request_revisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.expense_requests (id),
  revision_no integer not null check (revision_no > 0),
  snapshot jsonb not null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (request_id, revision_no)
);

create table public.expense_status_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.expense_requests (id),
  from_status public.expense_status not null,
  to_status public.expense_status not null,
  reason text check (char_length(reason) <= 500),
  amount_before integer,
  amount_after integer,
  actor_id uuid not null references public.profiles (id),
  created_at timestamptz not null default clock_timestamp()
);
create index on public.expense_status_events (request_id, created_at);

create table public.expense_receipts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.expense_requests (id),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  original_name text not null check (char_length(original_name) between 1 and 120),
  uploaded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  -- 再提出で外した画像も、過去の申請内容（リビジョン）から確認できるように行を残す
  removed_at timestamptz,
  purged_at timestamptz
);
create index on public.expense_receipts (request_id);

create table public.expense_payments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.expense_requests (id),
  paid_on date not null,
  amount integer not null check (amount between 1 and 99999999),
  recorded_by uuid not null references public.profiles (id),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index on public.expense_payments (request_id);

-- 500円徴収 ----------------------------------------------------------------
create table public.collection_requests (
  id uuid primary key default gen_random_uuid(),
  purpose_id uuid not null references public.categories (id),
  activity_date date not null,
  amount_per_person integer not null check (amount_per_person between 1 and 99999999),
  remit_to text not null check (char_length(remit_to) between 1 and 500),
  note text check (char_length(note) <= 1000),
  idempotency_key text not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.collection_members (
  id uuid primary key default gen_random_uuid(),
  collection_request_id uuid not null references public.collection_requests (id),
  user_id uuid not null references public.profiles (id),
  status public.collection_member_status not null default 'unpaid',
  reported_at timestamptz,
  reported_paid_on date,
  payment_method public.payment_method,
  report_note text check (char_length(report_note) <= 500),
  report_attachment_path text unique,
  attachment_purged_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by uuid references public.profiles (id),
  returned_reason text check (char_length(returned_reason) <= 500),
  created_at timestamptz not null default now(),
  unique (collection_request_id, user_id),
  constraint confirmed_has_time check ((status = 'confirmed') = (confirmed_at is not null))
);
create index on public.collection_members (user_id, status);

-- 収入・支出・台帳 ---------------------------------------------------------
create table public.income_records (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id),
  title text not null check (char_length(title) between 1 and 100),
  received_on date not null,
  amount integer not null check (amount between 1 and 99999999),
  note text check (char_length(note) <= 1000),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.manual_expenses (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id),
  title text not null check (char_length(title) between 1 and 100),
  paid_on date not null,
  amount integer not null check (amount between 1 and 99999999),
  note text check (char_length(note) <= 1000),
  receipt_path text unique,
  receipt_purged_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.opening_balances (
  fiscal_year integer primary key check (fiscal_year between 2000 and 2200),
  amount integer not null check (amount between 0 and 999999999),
  note text check (char_length(note) <= 500),
  set_by uuid not null references public.profiles (id),
  set_at timestamptz not null default now()
);

create table public.accounting_transactions (
  id uuid primary key default gen_random_uuid(),
  direction public.txn_direction not null,
  amount integer not null check (amount between 1 and 99999999),
  -- 取消（reversal）は元の取引と同じ direction で記録し、集計ではマイナスとして数える
  signed_amount integer not null generated always as (case when source = 'reversal' then -amount else amount end) stored,
  txn_date date not null,
  activity_date date not null,
  source public.txn_source not null,
  category_id uuid not null references public.categories (id),
  income_record_id uuid references public.income_records (id),
  manual_expense_id uuid references public.manual_expenses (id),
  expense_request_id uuid references public.expense_requests (id),
  expense_payment_id uuid references public.expense_payments (id),
  collection_request_id uuid references public.collection_requests (id),
  collection_member_id uuid references public.collection_members (id),
  -- 入金確認を取り消したあとに確認し直した回数（通常は1）。取消なしの2回目の計上は一意制約で弾かれる
  generation smallint not null default 1 check (generation > 0),
  reverses_id uuid references public.accounting_transactions (id),
  reason text check (char_length(reason) between 1 and 500),
  idempotency_key text not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint txn_links check (
    (source in ('reversal', 'correction')) = (reverses_id is not null)
    and (source not in ('reversal', 'correction') or reason is not null)
    and (source <> 'manual_income' or income_record_id is not null)
    and (source <> 'manual_expense' or manual_expense_id is not null)
    and (source <> 'collection' or (collection_request_id is not null and collection_member_id is not null))
    and (source <> 'expense_payment' or (expense_request_id is not null and expense_payment_id is not null))
    and num_nonnulls(income_record_id, manual_expense_id, expense_payment_id, collection_member_id) = 1)
);
create unique index txn_once_collection on public.accounting_transactions (collection_member_id, generation) where source = 'collection';
create unique index txn_once_payment on public.accounting_transactions (expense_payment_id) where source = 'expense_payment';
create unique index txn_once_income on public.accounting_transactions (income_record_id) where source = 'manual_income';
create unique index txn_once_manual_expense on public.accounting_transactions (manual_expense_id) where source = 'manual_expense';
create unique index txn_once_reversal on public.accounting_transactions (reverses_id) where source = 'reversal';
create unique index txn_once_correction on public.accounting_transactions (reverses_id) where source = 'correction';
create index on public.accounting_transactions (txn_date);
create index on public.accounting_transactions (activity_date);
create index on public.accounting_transactions (expense_request_id);
create index on public.accounting_transactions (collection_request_id);

-- お知らせ・通知・メール ---------------------------------------------------
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  body text not null check (char_length(body) between 1 and 5000),
  importance public.notice_importance not null default 'normal',
  author_id uuid not null references public.profiles (id),
  -- 一般会員は他人のプロフィールを読めないため、投稿時の氏名を持つ
  author_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on public.notices (created_at desc) where deleted_at is null;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  type text not null,
  title text not null,
  body text not null,
  link text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);
create index on public.notifications (user_id) where read_at is null;

create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_address text not null,
  template text not null,
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts smallint not null default 0,
  last_error text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on public.email_outbox (created_at) where status in ('pending', 'sending');

-- 操作履歴・回数制限 -------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  target_table text not null,
  target_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.audit_logs (created_at desc);
create index on public.audit_logs (action);

create table private.rate_limit_events (
  user_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);
create index on private.rate_limit_events (user_id, action, created_at);

-- 追記のみのテーブル。service_role も含めて誰にも書き換えさせない
create function private.reject_change() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% は追記のみです', tg_table_name using errcode = '42501';
end $$;
create trigger append_only before update or delete on public.accounting_transactions for each row execute function private.reject_change();
create trigger append_only_t before truncate on public.accounting_transactions for each statement execute function private.reject_change();
create trigger append_only before update or delete on public.audit_logs for each row execute function private.reject_change();
create trigger append_only_t before truncate on public.audit_logs for each statement execute function private.reject_change();
