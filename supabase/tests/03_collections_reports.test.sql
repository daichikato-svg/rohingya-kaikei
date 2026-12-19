begin;
\ir _helpers.inc
select no_plan();
create function pg_temp.m(p text) returns uuid language sql as $$ select m.id from collection_members m where m.collection_request_id = (select v from ctx where k = 'c') and m.user_id = pg_temp.uid(p) $$;
create function pg_temp.rep(p_from text, p_to text, p_basis text, p_key text) returns text language sql as $$ select report_summary(p_from::date, p_to::date, p_basis) ->> p_key $$;
-- ほかのデータが混ざらないように、ローカルの既存データがあればここで失敗させる
select is((select count(*)::int from accounting_transactions), 0, '前提：台帳は空（supabase db reset 直後に実行する）');

select pg_temp.login('t1', 'aal2');
insert into ctx select 'c', create_collection(pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 500, 'PayPay: xxx', null, array[pg_temp.uid('m1'), pg_temp.uid('m2')], 'ck');
select is(create_collection(pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 500, 'PayPay: xxx', null, array[pg_temp.uid('m1')], 'ck'), (select v from ctx where k = 'c'), '二重送信でも依頼は1つ');
select pg_temp.login('m1');
select is((select count(*)::int from collection_members), 1, '自分の分だけ見える');
select is((select count(*)::int from collection_requests), 1, '対象の依頼が見える');
select report_collection_payment((select id from collection_members), pg_temp.today(), 'app', null);
select throws_ok($$select confirm_collection_payment((select id from collection_members))$$, '42501', null, '会員は入金確認できない');
select pg_temp.login('m2');
select throws_ok(format($$select report_collection_payment(%L, pg_temp.today(), 'app', null)$$, pg_temp.uid('m1')), '徴収の対象が見つかりません', '他人の分は報告できない');
select pg_temp.login('t2', 'aal1');
select is((select count(*)::int from collection_requests), 0, '対象でない人には見えない');

select pg_temp.login('t1', 'aal2');
select throws_ok($$select update_collection((select v from ctx where k = 'c'), pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 500, 'x', null, array[pg_temp.uid('m2')])$$, '送金報告済みの会員は対象から外せません。先に未払いに戻してください', '報告済みの会員は外せない');
select throws_ok($$select update_collection((select v from ctx where k = 'c'), pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 600, 'x', null, array[pg_temp.uid('m1'), pg_temp.uid('m2')])$$, '送金報告済みの会員がいるため、1人あたりの金額は変えられません', '送金報告のあとは金額を変えられない');
select return_collection_payment(pg_temp.m('m1'), '入金なし');
select is((select status::text from collection_members where id = pg_temp.m('m1')), 'unpaid', '未払いに戻せる');
select confirm_collection_payment(pg_temp.m('m1')); select confirm_collection_payment(pg_temp.m('m1'));
select is((select sum(signed_amount)::int from accounting_transactions), 500, '2回確認しても収入は1回');
select pg_temp.logout();
select throws_ok($$insert into accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, collection_request_id, collection_member_id, idempotency_key, created_by)
  select direction, amount, txn_date, activity_date, source, category_id, collection_request_id, collection_member_id, 'other', created_by from accounting_transactions$$, '23505', null, 'DBの一意制約でも二重計上を防ぐ');
select throws_ok($$delete from accounting_transactions$$, '42501', null, '台帳は消せない');
select throws_ok($$update accounting_transactions set amount = 1$$, '42501', null, '台帳は書き換えられない');
select pg_temp.login('t1', 'aal2');
select throws_ok($$select delete_collection((select v from ctx where k = 'c'))$$, '入金確認済みの会員がいるため変更できません。誤りは台帳の取消・訂正で直してください', '確認済みがあると削除できない');
select reverse_transaction((select id from accounting_transactions), '別人の入金だった');
select is((select status::text from collection_members where id = pg_temp.m('m1')), 'unpaid', '取消で未払いに戻る');
select throws_ok($$select reverse_transaction((select id from accounting_transactions where source = 'collection'), 'x')$$, 'この取引はすでに取消・訂正されています', '同じ取引は2回取り消せない');
select confirm_collection_payment(pg_temp.m('m1'));
select is((select sum(signed_amount)::int || '/' || count(*) from accounting_transactions), '500/3', '取消後に確認し直せる（行は消えない）');
select is((select confirmed_total::int || '/' || planned_total || '/' || unpaid_count || '/' || confirmed_count from collection_stats() where id = (select v from ctx where k = 'c')), '500/1000/1/1', '依頼ごとの集計');

-- 集計 -----------------------------------------------------------------------
select set_opening_balance(2025, 100000, '前年度から');
select create_manual_entry('income', pg_temp.cat('income', '三田祭'), '売上', '2025-11-20', 30000, null, 'i1');
select create_manual_entry('income', pg_temp.cat('income', '三田祭'), '売上', '2025-11-20', 30000, null, 'i1');
select create_manual_entry('expense', pg_temp.cat('manual_expense', '会場費'), '教室', '2025-12-01', 5000, null, 'x1');
select is(pg_temp.rep('2025-11-01', '2025-11-01', 'cash', 'income_total'), '30000', '手動収入は二重送信でも1回');
select throws_ok($$select create_manual_entry('income', pg_temp.cat('income', '三田祭'), '売上', '2025-11-20', 31000, null, 'i1')$$,
  'この登録はすでに記録されています。画面を更新して入力し直してください', '同じキーで違う内容の手動収入は拒否');
select throws_ok($$select create_manual_entry('income', pg_temp.cat('income', '三田祭'), 'チケット売上', '2025-11-20', 30000, null, 'i1')$$,
  'この登録はすでに記録されています。画面を更新して入力し直してください', '同じキーで名前だけ違う手動収入も拒否');
select is(pg_temp.rep('2025-12-01', '2025-12-01', 'cash', 'opening_balance'), '130000', '期首残高＝年度期首＋それまでの収支');
select is(pg_temp.rep('2025-12-01', '2025-12-01', 'cash', 'closing_balance'), '125000', '期末残高');
select is(pg_temp.rep('2026-04-01', '2026-04-01', 'cash', 'opening_balance'), '125000', '期首残高が未登録の年度は前年度末を引き継ぐ');
select is(pg_temp.rep('2026-04-01', '2026-04-01', 'cash', 'opening_registered'), 'false', '未登録であることが分かる');
-- 訂正は元の月に反映
select correct_transaction((select id from accounting_transactions where source = 'manual_income'), 20000, '桁の間違い');
select is(pg_temp.rep('2025-11-01', '2025-11-01', 'cash', 'income_total'), '20000', '訂正が元の月に反映される');
select is(pg_temp.rep('2025-11-01', '2025-11-01', 'cash', 'income_count'), '1', '訂正しても件数は1件');
select is(pg_temp.rep(pg_temp.today()::text, pg_temp.today()::text, 'activity', 'collection_income'), case when date_trunc('month', pg_temp.today()) = '2026-05-01' then '500' else '0' end, '活動ベースでは徴収を確認日に数えない');
select is(pg_temp.rep('2026-05-01', '2026-05-01', 'activity', 'collection_income'), '500', '活動ベースでは徴収を活動日に数える');
-- 経費：現金は振込額、活動は承認額
select pg_temp.login('m1'); select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'e', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), '2025-10-05', null, null, 8680, null);
select submit_expense((select v from ctx where k = 'e'));
select pg_temp.login('t1', 'aal2');
select approve_expense((select v from ctx where k = 'e'), 8680, null, 1);
select record_expense_payment((select v from ctx where k = 'e'), '2025-12-10', 2, 'p1');
select is(pg_temp.rep('2025-12-01', '2025-12-01', 'cash', 'expense_total'), '5002', '現金ベースの支出は振込額');
select is(pg_temp.rep('2025-10-01', '2025-10-01', 'cash', 'expense_total'), '0', '現金ベースでは利用日に数えない');
select is(pg_temp.rep('2025-10-01', '2025-10-01', 'activity', 'expense_total'), '8680', '活動ベースは承認額を利用日に数える');
select is(pg_temp.rep('2025-10-01', '2025-10-01', 'activity', 'pending_payment_total'), '8678', '未払い残額');
-- 任意期間＝月次の合計、年次グラフとも一致
select is((select sum(pg_temp.rep(m::date::text, m::date::text, b, k)::bigint) from generate_series('2025-04-01'::timestamp, '2026-03-01', '1 month') m), pg_temp.rep('2025-04-01', '2026-03-01', b, k)::numeric, '月次の合計と任意期間が一致 ' || b || ' ' || k)
  from unnest(array['cash', 'activity']) b, unnest(array['income_total', 'expense_total', 'net', 'income_count', 'request_count', 'requested_total']) k;
select is((select (y ->> 'income') || '/' || (y ->> 'expense') from jsonb_array_elements(report_yearly(2025, 1, 'cash')) y), pg_temp.rep('2025-04-01', '2026-03-01', 'cash', 'income_total') || '/' || pg_temp.rep('2025-04-01', '2026-03-01', 'cash', 'expense_total'), '年次グラフも同じ数字');
select is((select sum((x ->> 'amount')::int)::text from jsonb_array_elements(report_summary('2025-04-01', '2026-03-01', 'cash') -> 'expense_by_category') x), pg_temp.rep('2025-04-01', '2026-03-01', 'cash', 'expense_total'), '内訳の合計が総額と一致');
select is((select sum((x ->> 'paid')::int)::text from jsonb_array_elements(report_details('2025-04-01', '2026-03-01', 'cash') -> 'by_member') x), pg_temp.rep('2025-04-01', '2026-03-01', 'cash', 'request_expense'), '会員別の合計が経費の支出と一致');

-- 期首残高を登録した年度をまたいでも、期末残高は最後の月の残高と同じ
select set_opening_balance(2026, 50000, '監査で確定');
select create_manual_entry('income', pg_temp.cat('income', '三田祭'), '売上', '2026-04-20', 1000, null, 'i2');
select is(pg_temp.rep('2025-04-01', '2026-05-01', 'cash', 'closing_balance'),
  (select x ->> 'balance' from jsonb_array_elements(report_summary('2025-04-01', '2026-05-01', 'cash') -> 'months') x where x ->> 'month' = '2026-05'),
  '年度をまたいだ期末残高が最後の月の残高と一致');
select is(pg_temp.rep('2025-04-01', '2026-05-01', 'cash', 'closing_balance'), '51000', '年度をまたいだ期末残高は登録した期首残高から数える');

-- 翌年度の期首残高を先に登録しても、今年度の期末残高（現在の残高）は「期首残高＋純額」のまま変わらない
select set_opening_balance(2027, 999999, '先に登録');
select is(pg_temp.rep('2026-04-01', '2027-03-01', 'cash', 'closing_balance'),
  (pg_temp.rep('2026-04-01', '2027-03-01', 'cash', 'opening_balance')::bigint + pg_temp.rep('2026-04-01', '2027-03-01', 'cash', 'net')::bigint)::text,
  '翌年度の期首残高を登録しても、今年度の期末残高＝期首残高＋純額');
select is((select x ->> 'balance' from jsonb_array_elements(report_summary('2026-04-01', '2027-03-01', 'cash') -> 'months') x where x ->> 'month' = '2027-03'),
  (pg_temp.rep('2026-04-01', '2027-03-01', 'cash', 'opening_balance')::bigint + pg_temp.rep('2026-04-01', '2027-03-01', 'cash', 'net')::bigint)::text,
  '今年度の最後の月の残高も期首残高＋純額');
select is(pg_temp.rep('2027-04-01', '2027-04-01', 'cash', 'opening_balance'), '999999', '翌年度は登録した期首残高から始まる');

select * from finish();
rollback;
