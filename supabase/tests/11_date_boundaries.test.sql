-- 日付の境目：日本時間の0時前後、月末、年度の切れ目、うるう年。
-- private.today() はこのトランザクションの中だけ差し替え、test.today で「今日」を動かす（ROLLBACK で元に戻る）
begin;
\ir _helpers.inc
select no_plan();
select is(private.today(), (now() at time zone 'Asia/Tokyo')::date, '差し替える前の private.today() は日本時間の今日');
create or replace function private.today() returns date language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('test.today', true), '')::date, (now() at time zone 'Asia/Tokyo')::date)
$$;
create function pg_temp.at(p date) returns void language sql as $$ select set_config('test.today', p::text, true) $$;
create function pg_temp.expense(p_used_on date) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.login('m1');
  v := public.save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), p_used_on, null, null, 1000, null);
  perform public.submit_expense(v);
  return v;
end $$;
create function pg_temp.overdue(p uuid) returns boolean language sql as $$ select is_overdue from public.expense_requests where id = p $$;
select pg_temp.login('m1'); select save_my_bank_account(repeat('A', 60), 1::smallint, '1234'); select pg_temp.logout();

-- 申請の期限（利用日から3か月） -----------------------------------------------------
select pg_temp.at('2026-04-30');
insert into ctx select 'e1', pg_temp.expense('2026-01-31');
select is(pg_temp.overdue((select v from ctx where k = 'e1')), false, '1月31日の利用は、4月30日（3か月後の月末）の提出なら期限内');
select pg_temp.at('2026-05-01');
insert into ctx select 'e2', pg_temp.expense('2026-01-31');
select is(pg_temp.overdue((select v from ctx where k = 'e2')), true, '1月31日の利用を5月1日に提出すると期限切れ');
-- 提出日時（timestamptz）を日本時間の日付にして判定する。修正して保存すると判定し直す
select pg_temp.logout();
update expense_requests set submitted_at = '2026-04-30 14:59:59+00' where id = (select v from ctx where k = 'e1'); -- 日本時間 4/30 23:59:59
select pg_temp.login('m1');
select save_expense((select v from ctx where k = 'e1'), pg_temp.cat('expense_type', '館林訪問の交通費'), '2026-01-31', null, null, 1000, null);
select is(pg_temp.overdue((select v from ctx where k = 'e1')), false, '日本時間 4月30日 23:59:59 の提出は期限内（UTC ではもう同じ日の 14:59）');
select pg_temp.logout();
update expense_requests set submitted_at = '2026-04-30 15:00:00+00' where id = (select v from ctx where k = 'e1'); -- 日本時間 5/1 0:00:00
select pg_temp.login('m1');
select save_expense((select v from ctx where k = 'e1'), pg_temp.cat('expense_type', '館林訪問の交通費'), '2026-01-31', null, null, 1000, null);
select is(pg_temp.overdue((select v from ctx where k = 'e1')), true, '日本時間 5月1日 0:00 の提出は期限切れ（UTC ではまだ4月30日）');
-- うるう年
select pg_temp.at('2028-02-29');
insert into ctx select 'e3', pg_temp.expense('2027-11-29');
insert into ctx select 'e4', pg_temp.expense('2027-11-30');
select is(pg_temp.overdue((select v from ctx where k = 'e3')) or pg_temp.overdue((select v from ctx where k = 'e4')), false, 'うるう年：11月29日・30日の利用は、2月29日の提出なら期限内');
select pg_temp.at('2028-03-01');
insert into ctx select 'e5', pg_temp.expense('2027-11-30');
select is(pg_temp.overdue((select v from ctx where k = 'e5')), true, 'うるう年：11月30日の利用を3月1日に提出すると期限切れ');
select pg_temp.at('2027-03-01');
insert into ctx select 'e6', pg_temp.expense('2026-11-30');
select is(pg_temp.overdue((select v from ctx where k = 'e6')), true, 'うるう年でない年：11月30日の利用は、3月1日の提出で期限切れ（2月28日まで）');

-- 未来の日付（「今日」の境目） --------------------------------------------------------
select pg_temp.at('2026-03-31');
select pg_temp.login('m1');
select throws_ok($$select submit_expense(save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), '2026-04-01', null, null, 1000, null))$$,
  '利用日に未来の日付は指定できません', '利用日が明日だと提出できない');
select pg_temp.login('t1', 'aal2');
select lives_ok($$select create_manual_entry('income', pg_temp.cat('income', '三田祭'), '架空', '2026-03-31', 10000, null, 'b1')$$, '今日の日付の収入は登録できる');
select throws_ok($$select create_manual_entry('income', pg_temp.cat('income', '三田祭'), '架空', '2026-04-01', 10000, null, 'b2')$$, '今日までの日付を入力してください', '明日の日付の収入は登録できない');
select approve_expense((select v from ctx where k = 'e6'), 1000, null, 1);
select throws_ok($$select record_expense_payment((select v from ctx where k = 'e6'), '2026-04-01', 500, 'p1')$$, '振込日は今日までの日付を入力してください', '明日の振込日は記録できない');
select lives_ok($$select record_expense_payment((select v from ctx where k = 'e6'), '2026-03-31', 500, 'p1')$$, '今日の振込日は記録できる');

-- 入金確認の日付（現金ベースの日付）は確認した日。年度の切れ目で別の年度になる
insert into ctx select 'c', create_collection(pg_temp.cat('collection_purpose', '館林訪問'), '2026-03-20', 500, '架空', null, array[pg_temp.uid('m1'), pg_temp.uid('m2')], 'bc');
select pg_temp.login('m1');
select throws_ok($$select report_collection_payment((select id from collection_members), '2026-04-01', 'app', null)$$, '送金日は今日までの日付を入力してください', '明日の送金日は報告できない');
select pg_temp.login('t1', 'aal2');
select confirm_collection_payment((select id from collection_members where user_id = pg_temp.uid('m1')));
select pg_temp.at('2026-04-01');
select confirm_collection_payment((select id from collection_members where user_id = pg_temp.uid('m2')));
select is((select string_agg(txn_date::text || ':' || activity_date, ',' order by txn_date) from accounting_transactions where source = 'collection'),
  '2026-03-31:2026-03-20,2026-04-01:2026-03-20', '入金確認は確認した日（3/31 と 4/1）で、活動日は依頼の日で記録する');
select is((select (y ->> 'year') || ':' || (y ->> 'income') from jsonb_array_elements(report_yearly(2026, 2, 'cash')) y order by 1 limit 1) || '/'
       || (select (y ->> 'year') || ':' || (y ->> 'income') from jsonb_array_elements(report_yearly(2026, 2, 'cash')) y order by 1 desc limit 1),
  '2025:10500/2026:500', '現金ベース：3月31日の入金は前年度、4月1日の入金は新年度に入る');
select is((select (y ->> 'income') from jsonb_array_elements(report_yearly(2025, 1, 'activity')) y), '11000', '活動ベース：どちらの入金も活動日（3月20日）の年度に入る');

-- 月末・うるう年・年度の切れ目の集計 ------------------------------------------------------
select pg_temp.at('2028-03-31');
select create_manual_entry('income', pg_temp.cat('income', '七夕祭'), '架空', d::date, a, null, 'm' || d) from (values
  ('2025-02-28', 1), ('2025-03-01', 2), ('2026-12-31', 4), ('2027-01-01', 8), ('2028-02-28', 16), ('2028-02-29', 32), ('2028-03-01', 64)) v(d, a);
select is(report_summary('2028-02-10', '2028-02-10', 'cash') ->> 'income_total', '48', 'うるう年の2月の報告に、2月29日の収入が入る（3月1日は入らない）');
select is(report_summary('2025-02-27', '2025-02-27', 'cash') ->> 'income_total', '1', '2月の報告は2月28日まで（月の途中の日を指定しても月初から月末）');
select is((select m ->> 'income' from jsonb_array_elements(report_summary('2028-01-01', '2028-03-01', 'cash') -> 'months') m where m ->> 'month' = '2028-02'), '48', '月ごとの欄の2月にも2月29日が入る');
select is(fiscal_year_of('2026-03-31') || '/' || fiscal_year_of('2026-04-01') || '/' || fiscal_year_end(2027) || '/' || fiscal_year_of('2028-02-29'), '2025/2026/2028-03-31/2027',
  '年度の切れ目：3月31日は前年度、4月1日は新年度。2027年度の最後は2028年3月31日');
select is(report_summary('2027-04-01', '2028-03-01', 'cash') ->> 'income_total', '112', '2027年度の報告は2028年2月29日と3月1日を含む');
select is(report_summary('2028-03-01', '2028-03-01', 'cash') ->> 'opening_balance',
          (10500 + 500 + 1 + 2 + 4 + 8 + 16 + 32 - 500)::text, '3月の期首残高＝2月29日までの収支（期首残高が未登録の年度は前年度末を引き継ぐ）');

-- 年度の開始月を変えたとき（設定は、まだ始まっていない最初の年度から適用する） -------------------------
select pg_temp.at('2027-02-01');
select pg_temp.login('ad', 'aal2');
select update_settings(true, 1::smallint);
select is((select effective_from_year || ':' || start_month from fiscal_year_rules order by effective_from_year desc limit 1), '2028:1',
  '2027年2月に1月始まりに変えると、2028年度から適用する（2027年1月1日はもう過ぎている）');
select is(fiscal_year_start(2027) || '/' || fiscal_year_end(2027) || '/' || fiscal_year_start(2028) || '/' || fiscal_year_end(2028), '2027-04-01/2027-12-31/2028-01-01/2028-12-31',
  '切り替えの年度（2027年度）は4月から12月まで。次の年度は1月から');
select is(fiscal_year_of('2027-12-31') || '/' || fiscal_year_of('2028-01-01'), '2027/2028', '12月31日と1月1日で年度が変わる');
select pg_temp.login('t1', 'aal2');
select is((select string_agg((y ->> 'year') || ':' || (y ->> 'income'), ',' order by y ->> 'year') from jsonb_array_elements(report_yearly(2028, 3, 'cash')) y),
  '2026:512,2027:0,2028:112', '年次グラフも新しい年度の区切りで数える');
select set_opening_balance(2027, 1000, '架空');
select is(report_summary('2028-01-01', '2028-01-01', 'cash') ->> 'opening_balance', '1000', '新しい年度の期首残高は、前の年度（4月〜12月）の期首残高から引き継ぐ');

-- 保管期間（年度の終わりから3年）を過ぎた画像 ------------------------------------------------
select pg_temp.logout();
delete from fiscal_year_rules where effective_from_year > 2000;
select pg_temp.at('2026-03-31');
select pg_temp.login('m1');
insert into ctx select 'r1', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), '2023-03-31', null, null, 1000, null);
insert into ctx select 'r2', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), '2023-04-01', null, null, 1000, null);
insert into ctx select 'r3', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), '2025-03-31', null, null, 1000, null);
insert into ctx select 'r4', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), '2025-04-01', null, null, 1000, null);
select pg_temp.logout();
select register_receipt(pg_temp.uid('m1'), v, pg_temp.uid('m1') || '/' || v || '/' || k || '.jpg', 'image/jpeg', 100, k || '.jpg') from ctx where k in ('r1', 'r2', 'r3', 'r4');
select mark_images_backed_up(array(select 'receipts/' || pg_temp.uid('m1') || '/' || v || '/' || k || '.jpg' from ctx where k in ('r1', 'r2', 'r3', 'r4')));
-- 一覧に出た画像のファイル名（r1〜r4）
create function pg_temp.names(p_fn text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.login('ad', 'aal2');
  execute format('select coalesce(string_agg(n, '','' order by n), '''') from (select replace(split_part(path, ''/'', 3), ''.jpg'', '''') n from public.%I()) s', p_fn) into v;
  perform pg_temp.logout();
  return v;
end $$;
select is(pg_temp.names('list_expired_images'), '', '2023年3月31日（2022年度）の画像は、2026年3月31日にはまだ保管期間内');
select pg_temp.at('2026-04-01');
select is(pg_temp.names('list_expired_images'), 'r1', '2026年4月1日に保管期間を過ぎる。翌年度（2023年4月1日）の画像はまだ');
-- 保存先から外せる画像（前年度より前） --------------------------------------------------------
select pg_temp.at('2026-03-31');
select is(pg_temp.names('list_archivable_images'), 'r1,r2', '2026年3月31日（2025年度）に外せるのは2023年度までの画像（2024年度の画像はまだ前年度）');
select pg_temp.at('2026-04-01');
select is(pg_temp.names('list_archivable_images'), 'r1,r2,r3', '2026年4月1日（2026年度）には2024年度最後の日（2025年3月31日）の画像も外せる。2025年度の画像は外せない');

-- 利用日を入れていない下書きの画像は、下書きを作った日時を基準日にする。日本時間の4月1日 0:30 に作った下書きは新年度のもの
select pg_temp.login('m1');
insert into ctx select 'r5', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), null, null, null, null, null);
insert into ctx select 'r6', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), null, null, null, null, null);
select pg_temp.logout();
update expense_requests set created_at = '2023-03-31 15:30:00+00' where id = (select v from ctx where k = 'r5'); -- 日本時間 2023-04-01 0:30（2023年度）
update expense_requests set created_at = '2025-03-31 15:30:00+00' where id = (select v from ctx where k = 'r6'); -- 日本時間 2025-04-01 0:30（2025年度）
select register_receipt(pg_temp.uid('m1'), v, pg_temp.uid('m1') || '/' || v || '/' || k || '.jpg', 'image/jpeg', 100, k || '.jpg') from ctx where k in ('r5', 'r6');
select mark_images_backed_up(array(select 'receipts/' || pg_temp.uid('m1') || '/' || v || '/' || k || '.jpg' from ctx where k in ('r5', 'r6')));
select pg_temp.at('2026-04-01');
select is(pg_temp.names('list_expired_images'), 'r1', '日本時間 2023年4月1日 0:30 に作った下書きの画像は、2026年4月1日にはまだ保管期間内');
select is(pg_temp.names('list_archivable_images'), 'r1,r2,r3,r5', '日本時間 2025年4月1日 0:30 に作った下書きの画像（2025年度）は、2026年4月1日にはまだ外せない');

-- #106：画像の一覧は「境目の日付」を1回だけ計算する形に書き換えた。画像ごとに年度の関数で判定していた前の形と、
-- 年度の境目の前後の「今日」で結果が同じこと。年度の始まりの月を変えた場合と、保管年数を変えた場合も比べる
create function pg_temp.old_cond(p_base date, p_kind text) returns boolean language sql stable as $$
  select case p_kind
    when 'expired' then public.fiscal_year_end(public.fiscal_year_of(p_base))
                        + make_interval(years => (select receipt_retention_years from public.app_settings where id = 1)) < private.today()
    else public.fiscal_year_of(p_base) < public.fiscal_year_of(private.today()) - 1 end
$$;
-- 一覧の条件を外した全件（基準日つき）と、新しい関数の結果を比べる
create function pg_temp.image_diffs(p_days date[]) returns text[] language plpgsql as $$
declare d date; v text[] := '{}'; n text[];
begin
  foreach d in array p_days loop
    perform pg_temp.at(d);
    select array_agg(d || ' ' || x) into n from (
      (select 'expired ' || path from private.expired_images()
       except select 'expired ' || path from pg_temp.all_images() a where pg_temp.old_cond(a.base_date, 'expired'))
      union all
      (select 'expired+ ' || path from pg_temp.all_images() a where pg_temp.old_cond(a.base_date, 'expired') and a.purged = false
       except select 'expired+ ' || path from private.expired_images())
      union all
      (select 'archivable ' || path from private.archivable_images()
       except select 'archivable ' || path from pg_temp.all_images() a where pg_temp.old_cond(a.base_date, 'archivable'))
      union all
      (select 'archivable+ ' || path from pg_temp.all_images() a where pg_temp.old_cond(a.base_date, 'archivable') and a.archivable_state
       except select 'archivable+ ' || path from private.archivable_images())) s(x);
    v := v || coalesce(n, '{}');
  end loop;
  return v;
end $$;
create function pg_temp.all_images() returns table (path text, base_date date, purged boolean, archivable_state boolean) language sql stable as $$
  select e.storage_path, coalesce(r.used_on, (r.created_at at time zone 'Asia/Tokyo')::date), e.purged_at is not null,
    e.backed_up_at is not null and e.archived_at is null and e.purged_at is null
  from public.expense_receipts e join public.expense_requests r on r.id = e.request_id
  union all
  select m.report_attachment_path, c.activity_date, m.attachment_purged_at is not null,
    m.attachment_backed_up_at is not null and m.attachment_archived_at is null and m.attachment_purged_at is null
  from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id where m.report_attachment_path is not null
  union all
  select x.receipt_path, x.paid_on, x.receipt_purged_at is not null,
    x.receipt_backed_up_at is not null and x.receipt_archived_at is null and x.receipt_purged_at is null
  from public.manual_expenses x where x.receipt_path is not null
$$;
create temp table days as
  select array_agg(d::date order by d) as a from (
    select g + o * interval '1 day' as d from generate_series('2023-01-01'::date, '2031-12-01', '1 month') g, unnest(array[-1, 0]) o) s;
select ok((select count(*) from pg_temp.all_images()) >= 6, '前提：比べる画像がある');
select is(pg_temp.image_diffs((select a from days)), '{}'::text[], '画像の一覧：毎月の1日と前日（2023〜2031年）で、前の判定と同じ');
update app_settings set receipt_retention_years = 1 where id = 1;
select is(pg_temp.image_diffs((select a from days)), '{}'::text[], '画像の一覧：保管年数を1年にしても前の判定と同じ');
update app_settings set receipt_retention_years = 3 where id = 1;
insert into fiscal_year_rules (effective_from_year, start_month) values (2026, 1);
select is(pg_temp.image_diffs((select a from days)), '{}'::text[], '画像の一覧：2026年度から年度の始まりを1月に変えても前の判定と同じ');

select * from finish();
rollback;
