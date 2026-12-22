-- #105 と #106。テーブルの構造は変えない。関数の名前・引数・返す値の形も変えない。
--
-- #105：利用日を入れていない下書きの領収書は、下書きを作った日時を基準日にする。
--   これまでは created_at::date（DB の時刻帯＝UTC の日付）だったため、日本時間の0時〜9時に作った下書きが前日の扱いになり、
--   4月1日の0時〜9時に作ったものは前年度として、1年早く保管期間切れ・外せる扱いになっていた。日本時間の日付にする。
--
-- #106：画像の一覧と、長い期間の会計報告を速くする（docs/performance.md）。返す値は変えない。
--   画像の一覧は、画像1枚ごとに年度の関数を呼んでいた。「この日以前なら対象」という境目の日付を先に1回だけ計算する。
--   会計報告は、月の数だけ明細を読み直し、残高の関数を月の数だけ呼んでいた。月ごとにまとめて1回で集計する。

-- 画像の一覧 -------------------------------------------------------------------

-- 保管期間（会計年度の終了後 receipt_retention_years 年）を過ぎた画像。
-- 年度は日付の順に並ぶので、「年度の終わり + 保管年数 < 今日」となる最後の年度を1回だけ求め、その年度の終わりまでの基準日を対象にする。
-- 年度の規則（fiscal_year_rules）が始まる前の日付は年度が決まらない（fiscal_year_of が null）ため、これまでどおり対象にしない。
create or replace function private.expired_images() returns table (bucket text, path text, kind text, label text, base_date date)
language sql stable security definer set search_path = '' as $$
  with cfg as materialized (
    select min(f.effective_from_year) as first_year, (select s.receipt_retention_years from public.app_settings s where s.id = 1) as years
    from public.fiscal_year_rules f),
  b as materialized (
    select public.fiscal_year_start(cfg.first_year) as lo,
      (select public.fiscal_year_end(max(y)) from generate_series(cfg.first_year, public.fiscal_year_of(private.today())) y
       where public.fiscal_year_end(y) + make_interval(years => cfg.years) < private.today()) as hi
    from cfg)
  select i.* from (
    select 'receipts'::text, e.storage_path, 'receipt'::text, '経費の領収書（' || p.full_name || '）',
      coalesce(r.used_on, (r.created_at at time zone 'Asia/Tokyo')::date)
    from public.expense_receipts e join public.expense_requests r on r.id = e.request_id join public.profiles p on p.id = r.applicant_id where e.purged_at is null
    union all
    select 'payment-proofs', m.report_attachment_path, 'proof', '送金報告の画像（' || p.full_name || '）', c.activity_date
    from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id join public.profiles p on p.id = m.user_id
    where m.report_attachment_path is not null and m.attachment_purged_at is null
    union all
    select 'manual-receipts', x.receipt_path, 'manual', '手動支出の領収書（' || x.title || '）', x.paid_on
    from public.manual_expenses x where x.receipt_path is not null and x.receipt_purged_at is null
  ) i (bucket, path, kind, label, base_date), b
  where i.base_date between b.lo and b.hi
$$;

-- 保存先から外せる画像：基準日の年度が前年度より前（＝前年度の始まりより前の日付）で、B2 に送ってあり、まだ外しても消してもいないもの
create or replace function private.archivable_images() returns table (bucket text, path text, kind text, label text, base_date date)
language sql stable security definer set search_path = '' as $$
  with b as materialized (
    select public.fiscal_year_start(min(f.effective_from_year)) as lo,
      public.fiscal_year_start(public.fiscal_year_of(private.today()) - 1) as hi
    from public.fiscal_year_rules f)
  select i.* from (
    select 'receipts'::text, e.storage_path, 'receipt'::text, '経費の領収書（' || p.full_name || '）',
      coalesce(r.used_on, (r.created_at at time zone 'Asia/Tokyo')::date)
    from public.expense_receipts e join public.expense_requests r on r.id = e.request_id join public.profiles p on p.id = r.applicant_id
    where e.backed_up_at is not null and e.archived_at is null and e.purged_at is null
    union all
    select 'payment-proofs', m.report_attachment_path, 'proof', '送金報告の画像（' || p.full_name || '）', c.activity_date
    from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id join public.profiles p on p.id = m.user_id
    where m.report_attachment_path is not null and m.attachment_backed_up_at is not null and m.attachment_archived_at is null and m.attachment_purged_at is null
    union all
    select 'manual-receipts', x.receipt_path, 'manual', '手動支出の領収書（' || x.title || '）', x.paid_on
    from public.manual_expenses x
    where x.receipt_path is not null and x.receipt_backed_up_at is not null and x.receipt_archived_at is null and x.receipt_purged_at is null
  ) i (bucket, path, kind, label, base_date), b
  where i.base_date >= b.lo and i.base_date < b.hi
$$;

-- 会計報告 ---------------------------------------------------------------------

-- p_from の月から p_to の月までの、各月の終わり時点の残高。private.balance_through(月末) と同じ値を返す。
-- 年度の始まりは必ず月の1日なので、台帳を月ごとに1回だけ合計し、各月の「期首残高を登録した年度の始まり〜その月」を足す
create function private.month_end_balances(p_from date, p_to date) returns table (month date, balance bigint)
language sql stable security definer set search_path = '' as $$
  with m as materialized (
    select g::date as month, ob.amount,
      case when ob.fiscal_year is not null then public.fiscal_year_start(ob.fiscal_year) end as base_start
    from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') g
    left join lateral (
      select o.fiscal_year, o.amount from public.opening_balances o
      where o.fiscal_year <= public.fiscal_year_of((g + interval '1 month - 1 day')::date)
      order by o.fiscal_year desc limit 1) ob on true),
  net as materialized (
    select date_trunc('month', t.txn_date)::date as month,
      sum(case t.direction when 'income' then t.signed_amount else -t.signed_amount end) as amount
    from public.accounting_transactions t
    where t.txn_date >= (select min(coalesce(m.base_start, '-infinity'::date)) from m)
      and t.txn_date < (date_trunc('month', p_to) + interval '1 month')::date
    group by 1)
  select m.month,
    (coalesce(m.amount, 0) + coalesce((select sum(n.amount) from net n where n.month <= m.month and (m.base_start is null or n.month >= m.base_start)), 0))::bigint
  from m
$$;
revoke execute on function private.month_end_balances(date, date) from public;

-- p_from_month・p_to_month は月の中の任意の日でよい（月初から月末までに広げる）
create or replace function public.report_summary(p_from_month date, p_to_month date, p_basis text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date := date_trunc('month', p_from_month)::date;
  v_to date := (date_trunc('month', p_to_month) + interval '1 month - 1 day')::date;
  v jsonb; v_req jsonb; v_open bigint; v_reg boolean; v_close bigint;
begin
  perform private.assert_report_args(v_from, v_to, p_basis);
  select b.balance, b.registered into v_open, v_reg from private.balance_before(v_from) b;
  -- 月ごとの残高と同じ計算で、期間の最終日の終わり時点の残高を出す
  v_close := private.balance_through(v_to);

  with e as materialized (select * from private.report_entries(v_from, v_to, p_basis)),
  per_month as (
    select date_trunc('month', entry_date)::date as month,
      sum(amount) filter (where direction = 'income') as income,
      sum(amount) filter (where direction = 'expense') as expense
    from e group by 1),
  months as (
    select b.month, coalesce(pm.income, 0) as income, coalesce(pm.expense, 0) as expense, b.balance
    from private.month_end_balances(v_from, v_to) b left join per_month pm on pm.month = b.month),
  cats as (
    select e.direction, case when e.is_collection then '徴収（' || c.name || '）' when e.expense_request_id is not null then c.name else
             case when e.direction = 'expense' then '手動：' || c.name else c.name end end as name, sum(e.amount) as amount
    from e join public.categories c on c.id = e.category_id group by 1, 2 having sum(e.amount) <> 0)
  select jsonb_build_object(
    'income_total', coalesce((select sum(amount) from e where direction = 'income'), 0),
    'collection_income', coalesce((select sum(amount) from e where direction = 'income' and is_collection), 0),
    'other_income', coalesce((select sum(amount) from e where direction = 'income' and not is_collection), 0),
    'income_count', (select count(*) from e where direction = 'income' and countable),
    'expense_total', coalesce((select sum(amount) from e where direction = 'expense'), 0),
    'request_expense', coalesce((select sum(amount) from e where direction = 'expense' and expense_request_id is not null), 0),
    'manual_expense', coalesce((select sum(amount) from e where direction = 'expense' and expense_request_id is null), 0),
    'income_by_category', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'amount', amount) order by amount desc, name) from cats where direction = 'income'), '[]'),
    'expense_by_category', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'amount', amount) order by amount desc, name) from cats where direction = 'expense'), '[]'),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(month, 'YYYY-MM'), 'income', income, 'expense', expense, 'balance', balance) order by month) from months))
  into v;

  -- 経費申請の件数・金額は、基準にかかわらず利用日が期間内の申請を数える。振込済み額は申請ごとに台帳を1回だけ合計する
  select jsonb_build_object(
    'request_count', count(*),
    'requested_total', coalesce(sum(r.requested_amount), 0),
    'approved_total', coalesce(sum(r.approved_amount), 0),
    'request_paid_total', coalesce(sum(p.paid), 0),
    'pending_payment_total', coalesce(sum(r.approved_amount - p.paid) filter (where r.status = 'approved'), 0))
  into v_req
  from public.expense_requests r
  left join lateral (select coalesce(sum(t.signed_amount), 0)::integer as paid from public.accounting_transactions t where t.expense_request_id = r.id) p on true
  where r.used_on between v_from and v_to and r.deleted_at is null and r.status not in ('draft', 'withdrawn');

  return v || v_req || jsonb_build_object(
    'from', v_from, 'to', v_to, 'basis', p_basis,
    'net', (v ->> 'income_total')::bigint - (v ->> 'expense_total')::bigint,
    'opening_balance', v_open, 'opening_registered', v_reg, 'closing_balance', v_close);
end $$;
