-- 集計。概要・収支・月次報告・グラフはすべてここの関数だけを使う

-- 期間内の収入・支出の明細。すべての集計の元になる唯一の定義
--   cash     … 台帳を現金が動いた日（txn_date）で数える
--   activity … 収入と手動支出は台帳の activity_date、経費は承認額を利用日で数える
create function private.report_entries(p_from date, p_to date, p_basis text)
returns table (entry_date date, direction public.txn_direction, amount integer, category_id uuid, is_collection boolean, expense_request_id uuid, countable boolean)
language sql stable security definer set search_path = '' as $$
  select case p_basis when 'cash' then t.txn_date else t.activity_date end, t.direction, t.signed_amount, t.category_id,
         t.collection_member_id is not null, t.expense_request_id,
         t.source <> 'reversal' and not exists (select 1 from public.accounting_transactions x where x.reverses_id = t.id)
  from public.accounting_transactions t
  where case p_basis when 'cash' then t.txn_date else t.activity_date end between p_from and p_to
    and (p_basis = 'cash' or t.expense_request_id is null)
  union all
  select r.used_on, 'expense', r.approved_amount, r.expense_type_id, false, r.id, true
  from public.expense_requests r
  where p_basis = 'activity' and r.status in ('approved', 'paid') and r.used_on between p_from and p_to
$$;

-- p_date の開始時点の残高。直近に登録された期首残高に、その年度の開始からの現金収支を足す
create function private.balance_before(p_date date, out balance bigint, out registered boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_fy integer := public.fiscal_year_of(p_date); v_base public.opening_balances;
begin
  select * into v_base from public.opening_balances where fiscal_year <= v_fy order by fiscal_year desc limit 1;
  registered := coalesce(v_base.fiscal_year = v_fy, false);
  select coalesce(v_base.amount, 0) + coalesce(sum(case direction when 'income' then signed_amount else -signed_amount end), 0) into balance
  from public.accounting_transactions
  where txn_date < p_date and (v_base.fiscal_year is null or txn_date >= public.fiscal_year_start(v_base.fiscal_year));
end $$;

-- p_date の終わり時点の残高。p_date が属する年度（またはそれ以前で直近）の期首残高から数える。
-- 翌年度の期首残高を先に登録しても、今年度の期末残高や現在の残高が変わらないようにするため、balance_before(p_date + 1) は使わない
create function private.balance_through(p_date date) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v_fy integer := public.fiscal_year_of(p_date); v_base public.opening_balances; v bigint;
begin
  select * into v_base from public.opening_balances where fiscal_year <= v_fy order by fiscal_year desc limit 1;
  select coalesce(v_base.amount, 0) + coalesce(sum(case direction when 'income' then signed_amount else -signed_amount end), 0) into v
  from public.accounting_transactions
  where txn_date <= p_date and (v_base.fiscal_year is null or txn_date >= public.fiscal_year_start(v_base.fiscal_year));
  return v;
end $$;

create function private.assert_report_args(p_from date, p_to date, p_basis text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_treasurer();
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 * 10 then perform private.fail('期間の指定が正しくありません'); end if;
  if p_basis is null or p_basis not in ('cash', 'activity') then perform private.fail('集計の基準が正しくありません'); end if;
end $$;

-- p_from_month・p_to_month は月の中の任意の日でよい（月初から月末までに広げる）
create function public.report_summary(p_from_month date, p_to_month date, p_basis text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date := date_trunc('month', p_from_month)::date;
  v_to date := (date_trunc('month', p_to_month) + interval '1 month - 1 day')::date;
  v jsonb; v_req jsonb; v_open bigint; v_reg boolean; v_close bigint;
begin
  perform private.assert_report_args(v_from, v_to, p_basis);
  select b.balance, b.registered into v_open, v_reg from private.balance_before(v_from) b;
  -- 月ごとの残高と同じ関数で、期間の最終日の終わり時点の残高を計算する
  v_close := private.balance_through(v_to);

  with e as materialized (select * from private.report_entries(v_from, v_to, p_basis)),
  months as (
    select m::date as month,
      coalesce((select sum(amount) from e where direction = 'income' and entry_date >= m and entry_date < m + interval '1 month'), 0) as income,
      coalesce((select sum(amount) from e where direction = 'expense' and entry_date >= m and entry_date < m + interval '1 month'), 0) as expense,
      private.balance_through((m + interval '1 month - 1 day')::date) as balance
    from generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') m),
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

  -- 経費申請の件数・金額は、基準にかかわらず利用日が期間内の申請を数える
  select jsonb_build_object(
    'request_count', count(*),
    'requested_total', coalesce(sum(requested_amount), 0),
    'approved_total', coalesce(sum(approved_amount), 0),
    'request_paid_total', coalesce(sum(private.expense_paid_total(id)), 0),
    'pending_payment_total', coalesce(sum(approved_amount - private.expense_paid_total(id)) filter (where status = 'approved'), 0))
  into v_req
  from public.expense_requests
  where used_on between v_from and v_to and deleted_at is null and status not in ('draft', 'withdrawn');

  return v || v_req || jsonb_build_object(
    'from', v_from, 'to', v_to, 'basis', p_basis,
    'net', (v ->> 'income_total')::bigint - (v ->> 'expense_total')::bigint,
    'opening_balance', v_open, 'opening_registered', v_reg, 'closing_balance', v_close);
end $$;

-- 年度ごとの収入・支出（グラフ用）。report_summary と同じ明細から計算する
create function public.report_yearly(p_last_year integer, p_years integer, p_basis text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_treasurer();
  if p_years not between 1 and 10 or p_basis not in ('cash', 'activity') then perform private.fail('期間の指定が正しくありません'); end if;
  return (select jsonb_agg(jsonb_build_object('year', y,
      'income', coalesce((select sum(amount) from private.report_entries(public.fiscal_year_start(y), public.fiscal_year_end(y), p_basis) where direction = 'income'), 0),
      'expense', coalesce((select sum(amount) from private.report_entries(public.fiscal_year_start(y), public.fiscal_year_end(y), p_basis) where direction = 'expense'), 0)) order by y)
    from generate_series(p_last_year - p_years + 1, p_last_year) y);
end $$;

-- 報告の詳細（経費の区分別・会員別、徴収依頼別）
--   cash     … 期間内に振り込んだ申請と振込額、期間内に入金を確認した徴収
--   activity … 利用日・活動日が期間内のもの
create function public.report_details(p_from_month date, p_to_month date, p_basis text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date := date_trunc('month', p_from_month)::date;
  v_to date := (date_trunc('month', p_to_month) + interval '1 month - 1 day')::date;
begin
  perform private.assert_report_args(v_from, v_to, p_basis);
  return (
    with req as materialized (
      select r.id, r.applicant_id, r.expense_type_id, r.requested_amount, coalesce(r.approved_amount, 0) as approved,
        case p_basis when 'cash' then coalesce((select sum(t.signed_amount) from public.accounting_transactions t where t.expense_request_id = r.id and t.txn_date between v_from and v_to), 0)
                     else private.expense_paid_total(r.id) end as paid
      from public.expense_requests r
      where r.deleted_at is null and r.status not in ('draft', 'withdrawn')
        and case p_basis when 'activity' then r.used_on between v_from and v_to
            else exists (select 1 from public.accounting_transactions t where t.expense_request_id = r.id and t.txn_date between v_from and v_to) end),
    col as (
      select c.id, g.name, c.activity_date, c.amount_per_person,
        (select count(*) from public.collection_members m where m.collection_request_id = c.id) as members,
        (select count(*) from public.collection_members m where m.collection_request_id = c.id and m.status = 'confirmed') as confirmed,
        coalesce((select sum(t.signed_amount) from public.accounting_transactions t where t.collection_request_id = c.id
                  and (p_basis = 'activity' or t.txn_date between v_from and v_to)), 0) as amount
      from public.collection_requests c join public.categories g on g.id = c.purpose_id
      where case p_basis when 'activity' then c.activity_date between v_from and v_to
                and (c.deleted_at is null or exists (select 1 from public.accounting_transactions t where t.collection_request_id = c.id))
            else exists (select 1 from public.accounting_transactions t where t.collection_request_id = c.id and t.txn_date between v_from and v_to) end)
    select jsonb_build_object(
      'by_type', coalesce((select jsonb_agg(x order by x ->> 'name') from (
        select jsonb_build_object('name', c.name, 'count', count(*), 'requested', sum(requested_amount), 'approved', sum(approved), 'paid', sum(paid)) x
        from req join public.categories c on c.id = req.expense_type_id group by c.id, c.name) s), '[]'),
      'by_member', coalesce((select jsonb_agg(x order by (x ->> 'approved')::bigint desc, x ->> 'name') from (
        select jsonb_build_object('id', p.id, 'name', p.full_name, 'count', count(*), 'requested', sum(requested_amount), 'approved', sum(approved), 'paid', sum(paid)) x
        from req join public.profiles p on p.id = req.applicant_id group by p.id, p.full_name) s), '[]'),
      'collections', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'activity_date', activity_date, 'planned', amount_per_person * members,
        'members', members, 'confirmed', confirmed, 'amount', amount) order by activity_date) from col), '[]')));
end $$;

-- 徴収依頼ごとの集計。確認済み総額は台帳から計算する
create function public.collection_stats() returns table (id uuid, purpose text, activity_date date, amount_per_person integer,
  planned_total bigint, confirmed_total bigint, unpaid_count bigint, reported_count bigint, confirmed_count bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_treasurer();
  return query
    select c.id, g.name, c.activity_date, c.amount_per_person, c.amount_per_person * count(m.id),
      coalesce((select sum(t.signed_amount) from public.accounting_transactions t where t.collection_request_id = c.id), 0)::bigint,
      count(m.id) filter (where m.status = 'unpaid'), count(m.id) filter (where m.status = 'reported'), count(m.id) filter (where m.status = 'confirmed'), c.created_at
    from public.collection_requests c join public.categories g on g.id = c.purpose_id left join public.collection_members m on m.collection_request_id = c.id
    where c.deleted_at is null group by c.id, g.name order by c.activity_date desc, c.created_at desc;
end $$;

-- 申請ごとの振込済み額。RLS で見える台帳は会計担当者だけなので、本人にはこの関数で返す
create function public.expense_paid_totals(p_ids uuid[]) returns table (request_id uuid, paid integer)
language sql stable security definer set search_path = '' as $$
  select r.id, private.expense_paid_total(r.id) from public.expense_requests r
  where r.id = any (p_ids) and ((r.applicant_id = auth.uid() and public.is_active_member()) or (public.is_treasurer() and public.has_aal2()))
$$;

create function public.expense_payment_history(p_id uuid) returns table (paid_on date, amount integer, source public.txn_source, reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.txn_date, t.signed_amount, t.source, t.reason, t.created_at
  from public.accounting_transactions t join public.expense_requests r on r.id = t.expense_request_id
  where r.id = p_id and ((r.applicant_id = auth.uid() and public.is_active_member()) or (public.is_treasurer() and public.has_aal2()))
  order by t.created_at, t.source desc
$$;
