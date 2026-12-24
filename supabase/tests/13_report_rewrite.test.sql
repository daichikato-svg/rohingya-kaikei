-- #106 で書き換えた会計報告（report_summary と private.month_end_balances）が、書き換える前と同じ値を返すこと。
-- 期首残高を飛び飛びの年度に登録した場合、翌年度の期首残高を先に登録した場合、年度の始まりの月を変えた場合で、
-- 書き換える前の関数（このテストの中に同じ本文で作る）とすべての期間・基準で比べる。
-- private.today() はこのトランザクションの中だけ差し替える（ROLLBACK で元に戻る）
begin;
\ir _helpers.inc
select no_plan();
create or replace function private.today() returns date language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('test.today', true), '')::date, (now() at time zone 'Asia/Tokyo')::date)
$$;
select set_config('test.today', '2028-06-30', true);

-- 書き換える前の report_summary（20261218000700_reports.sql と同じ本文。権限の確認だけ省く）
create function pg_temp.old_report_summary(p_from_month date, p_to_month date, p_basis text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_from date := date_trunc('month', p_from_month)::date;
  v_to date := (date_trunc('month', p_to_month) + interval '1 month - 1 day')::date;
  v jsonb; v_req jsonb; v_open bigint; v_reg boolean; v_close bigint;
begin
  select b.balance, b.registered into v_open, v_reg from private.balance_before(v_from) b;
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

-- 架空の台帳：2022年1月〜2028年6月、毎月の収入と支出（金額は月ごとに変える）、ときどき取消
select pg_temp.login('t1', 'aal2');
do $$ declare m date; i int := 0; v uuid; begin
  for m in select g::date from generate_series('2022-01-01'::date, '2028-06-01', '1 month') g loop
    i := i + 1;
    perform public.create_manual_entry('income', pg_temp.cat('income', '三田祭'), '売上', m + (i % 27), 10000 + i * 137, null, 'inc' || i);
    perform public.create_manual_entry('expense', pg_temp.cat('manual_expense', '会場費'), '教室', (m + interval '1 month - 1 day')::date, 3000 + i * 71, null, 'exp' || i);
    if i % 5 = 0 then
      perform public.create_manual_entry('income', pg_temp.cat('income', '三田祭'), '寄付', m, 500 * i, null, 'don' || i);
    end if;
  end loop;
end $$;
select pg_temp.logout();

-- 比べる期間：月・年度・暦年・長い期間（5年・全体）・年度をまたぐ期間
create temp table ranges (f date, t date);
insert into ranges select g::date, g::date from generate_series('2021-11-01'::date, '2028-08-01', '1 month') g;
insert into ranges select make_date(y, 4, 1), make_date(y + 1, 3, 1) from generate_series(2021, 2028) y;
insert into ranges select make_date(y, 1, 1), make_date(y, 12, 1) from generate_series(2022, 2028) y;
insert into ranges values ('2022-01-01', '2026-12-01'), ('2021-06-01', '2028-06-01'), ('2024-02-15', '2025-05-20'), ('2025-03-01', '2027-05-01');
grant all on ranges to public;

create function pg_temp.diffs() returns text[] language plpgsql as $$
declare v text[];
begin
  perform pg_temp.login('t1', 'aal2');
  create temp table cur on commit drop as select f, t, b, public.report_summary(f, t, b) as j from ranges, unnest(array['cash', 'activity']) b;
  perform pg_temp.logout();
  select array_agg(f || '〜' || t || ' ' || b order by f, t, b) into v from cur where j <> pg_temp.old_report_summary(f, t, b);
  drop table cur;
  return coalesce(v, '{}');
end $$;
create function pg_temp.balance_diffs() returns text[] language sql as $$
  select coalesce(array_agg(r.f || '〜' || r.t || ' ' || b.month order by r.f, b.month), '{}') from ranges r, private.month_end_balances(r.f, r.t) b
  where b.balance is distinct from private.balance_through((b.month + interval '1 month - 1 day')::date)
$$;
create function pg_temp.month_counts() returns text[] language sql as $$
  select coalesce(array_agg(r.f || '〜' || r.t order by r.f), '{}') from ranges r
  where (select count(*) from private.month_end_balances(r.f, r.t)) <> (date_part('year', age(date_trunc('month', r.t), date_trunc('month', r.f))) * 12 + date_part('month', age(date_trunc('month', r.t), date_trunc('month', r.f))) + 1)
$$;

select is(pg_temp.diffs(), '{}'::text[], '期首残高の登録なし：すべての期間・基準で書き換える前と同じ');
select is(pg_temp.balance_diffs(), '{}'::text[], '期首残高の登録なし：月末の残高が balance_through と同じ');
select is(pg_temp.month_counts(), '{}'::text[], '月末の残高は、期間の月の数だけ返す');

select pg_temp.login('t1', 'aal2');
select set_opening_balance(2023, 100000, '架空');
select set_opening_balance(2025, 50000, '架空');
select pg_temp.logout();
select is(pg_temp.diffs(), '{}'::text[], '期首残高を飛び飛びの年度に登録：書き換える前と同じ');
select is(pg_temp.balance_diffs(), '{}'::text[], '期首残高を飛び飛びの年度に登録：月末の残高が balance_through と同じ');

select pg_temp.login('t1', 'aal2');
select set_opening_balance(2028, 999999, '先に登録');
select pg_temp.logout();
select is(pg_temp.diffs(), '{}'::text[], '翌年度の期首残高を先に登録：書き換える前と同じ');
select is(pg_temp.balance_diffs(), '{}'::text[], '翌年度の期首残高を先に登録：月末の残高が balance_through と同じ');

-- 2027年度から年度の始まりを1月に変える（2026年度は 2026-04-01〜2026-12-31 になる）
insert into fiscal_year_rules (effective_from_year, start_month) values (2027, 1);
select is(pg_temp.diffs(), '{}'::text[], '年度の始まりの月を変えた：書き換える前と同じ');
select is(pg_temp.balance_diffs(), '{}'::text[], '年度の始まりの月を変えた：月末の残高が balance_through と同じ');

-- 経費申請の振込済み額（申請ごとに台帳を合計する部分）
select pg_temp.login('m1'); select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'e' || i, save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), make_date(2025, i, 10), null, null, 1000 * i, null) from generate_series(1, 4) i;
select submit_expense(v) from ctx where k like 'e%';
select pg_temp.logout();
create temp table revs as select k, v, (select max(revision_no) from expense_request_revisions where request_id = v) as rev from ctx where k like 'e%';
grant all on revs to public;
select pg_temp.login('t1', 'aal2');
-- e1：全額承認・全額振込、e2：減額して承認・一部振込、e3：承認だけ、e4：提出だけ
select approve_expense(v, case k when 'e2' then 1500 else 1000 * substr(k, 2)::int end, case k when 'e2' then '減額' end, rev) from revs where k in ('e1', 'e2', 'e3');
select record_expense_payment((select v from ctx where k = 'e1'), '2025-02-01', 1000, 'pay-e1');
select record_expense_payment((select v from ctx where k = 'e2'), '2025-03-01', 500, 'pay-e2');
select pg_temp.logout();
select is((select status::text from expense_requests where id = (select v from ctx where k = 'e1')), 'paid', '前提：全額振り込んだ申請は振込済み');
select is(pg_temp.diffs(), '{}'::text[], '経費申請（提出・承認・減額・一部振込・振込済み）があるとき：書き換える前と同じ');
select pg_temp.login('t1', 'aal2');
create temp table y2025 as select public.report_summary('2025-01-01', '2025-12-01', 'cash') as j;
select pg_temp.logout();
select is((select j ->> 'pending_payment_total' from y2025), '4000', '前提：未払い残額は e2 の残り1,000円（1,500円−500円）と e3 の3,000円');
select is((select j ->> 'request_paid_total' from y2025), '1500', '前提：振込済み額は e1 の 1,000円と e2 の 500円');

select * from finish();
rollback;
