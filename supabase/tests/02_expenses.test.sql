begin;
\ir _helpers.inc
select no_plan();
create function pg_temp.e(p text) returns uuid language sql as $$ select v from ctx where k = p $$;
create function pg_temp.st(p text) returns text language sql as $$ select status::text from expense_requests where id = pg_temp.e(p) $$;
create function pg_temp.sum_exp() returns bigint language sql as $$ select coalesce(sum(signed_amount), 0) from accounting_transactions where expense_request_id = pg_temp.e('a') $$;

select pg_temp.login('m1');
insert into ctx select 'a', save_expense(null, pg_temp.cat('expense_type', 'その他の経費'), pg_temp.today(), '', '', 8680, null);
select throws_ok($$select submit_expense(pg_temp.e('a'))$$, 'プロジェクト名と内容を入力してください', '区分ごとの必須項目を確認する');
select save_expense(pg_temp.e('a'), pg_temp.cat('expense_type', 'その他の経費'), pg_temp.today(), '三田祭', '材料', 8680, null);
select submit_expense(pg_temp.e('a')); select submit_expense(pg_temp.e('a'));
select is(pg_temp.st('a'), 'submitted', '提出できる');
select is((select count(*)::int from expense_status_events), 1, '二重に提出しても履歴は1つ');
select save_expense(pg_temp.e('a'), pg_temp.cat('expense_type', 'その他の経費'), pg_temp.today(), '三田祭', '材料と送料', 8680, null);
select is((select max(revision_no) from expense_request_revisions), 2, '申請済みの修正は控えが残る');
-- 期限超過
insert into ctx select 'old', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), (pg_temp.today() - interval '4 months')::date, null, null, 500, null);
select submit_expense(pg_temp.e('old'));
select ok((select is_overdue from expense_requests where id = pg_temp.e('old')), '3か月を過ぎた申請は期限超過（申請はできる）');
select ok(not (select is_overdue from expense_requests where id = pg_temp.e('a')), '期限内は超過にならない');
select throws_ok($$select submit_expense(save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today() + 1, null, null, 500, null))$$, '利用日に未来の日付は指定できません', '未来の利用日は提出できない');

select pg_temp.login('t1', 'aal2');
select review_expense(pg_temp.e('a'));
select throws_ok($$select return_expense(pg_temp.e('a'), '  ')$$, '理由を入力してください', '差し戻しは理由が必須');
select return_expense(pg_temp.e('a'), '内容を詳しく');
select is(pg_temp.st('a'), 'returned', '差し戻しできる');
select pg_temp.login('m1');
select is((select reason from expense_status_events where to_status = 'returned'), '内容を詳しく', '本人が理由を読める');
select save_expense(pg_temp.e('a'), pg_temp.cat('expense_type', 'その他の経費'), pg_temp.today(), '三田祭', '材料と送料の内訳', 8680, null);
select submit_expense(pg_temp.e('a'));
select is(pg_temp.st('a') || (select max(revision_no) from expense_request_revisions), 'submitted3', '修正して再提出でき、控えが増える');

select pg_temp.login('t1', 'aal2');
select throws_ok($$select approve_expense(pg_temp.e('a'), 8680, null, 3)$$, '申請者の振込先口座が登録されていません', '口座がないと承認できない');
select pg_temp.login('m1'); select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
select pg_temp.login('t1', 'aal2');
select throws_ok($$select approve_expense(pg_temp.e('a'), 8680, null, 2)$$, '申請内容が変更されています。画面を更新して確認し直してください', '古い画面からは承認できない');
select throws_ok($$select approve_expense(pg_temp.e('a'), 8000, null, 3)$$, '減額する理由を入力してください', '減額は理由が必須');
select throws_ok($$select approve_expense(pg_temp.e('a'), 9000, null, 3)$$, '承認額は申請額を超えられません', '申請額より多くできない');
select approve_expense(pg_temp.e('a'), 8000, '対象外を除く', 3);
select is(pg_temp.st('a'), 'approved', '承認できる');
select is(pg_temp.sum_exp(), 0::bigint, '承認だけでは支出にならない');

-- 振込
select record_expense_payment(pg_temp.e('a'), pg_temp.today(), 2, 'k1');
select throws_ok($$select delete_expense(pg_temp.e('a'), 'x')$$, '削除できるのは、承認前の申請と、承認後にまだ振り込んでいない申請だけです', '振り込んだ申請は削除できない');
select throws_ok($$select return_expense(pg_temp.e('a'), 'x')$$, 'この申請は差し戻しできません（振込を記録した申請は、先に台帳で振込を取り消してください）', '振り込んだ申請は差し戻せない');
select is(pg_temp.sum_exp(), 2::bigint, '支出は実際の振込額だけ');
select is(pg_temp.st('a'), 'approved', '一部の振込では振込待ちのまま');
select record_expense_payment(pg_temp.e('a'), pg_temp.today(), 2, 'k1');
select is(pg_temp.sum_exp(), 2::bigint, '同じ操作の再送信では二重に記録しない');
select throws_ok($$select record_expense_payment(pg_temp.e('a'), pg_temp.today(), 3, 'k1')$$, 'この振込はすでに記録されています。画面を更新してください', '同じキーで違う内容は拒否');
select throws_ok($$select record_expense_payment(pg_temp.e('a'), pg_temp.today(), 7999, 'k2')$$, '振込額の合計が承認額を超えます（残り7998円）', '承認額を超えて振り込めない');
select throws_ok($$select change_approved_amount(pg_temp.e('a'), 1, '理由')$$, 'すでに振り込んだ額より少なくできません', '振込済みより少なくできない');
select change_approved_amount(pg_temp.e('a'), 7000, '再計算');
select is((select amount_before || '>' || amount_after from expense_status_events where amount_after = 7000), '8000>7000', '承認額の変更が履歴に残る');
select record_expense_payment(pg_temp.e('a'), pg_temp.today(), 6998, 'k3');
select is(pg_temp.st('a'), 'paid', '合計が承認額に達したら振込済み');
select throws_ok($$select record_expense_payment(pg_temp.e('a'), pg_temp.today(), 1, 'k4')$$, '振込待ちの申請ではありません', '振込済みには追加できない');

-- 振込の訂正・取消で状態も戻る
select correct_transaction((select id from accounting_transactions where expense_request_id = pg_temp.e('a') and amount = 6998), 6000, '入力ミス');
select is(pg_temp.st('a') || pg_temp.sum_exp(), 'approved6002', '訂正すると残額が振込待ちに戻る');
select throws_ok($$select correct_transaction((select id from accounting_transactions where source = 'correction'), 99999, 'x')$$, '振込額の合計が承認額を超えます', '訂正でも承認額を超えられない');
select reverse_transaction((select id from accounting_transactions where source = 'correction'), '誤り');
select is(pg_temp.sum_exp(), 2::bigint, '訂正後の取引も取り消せる');
select pg_temp.logout();
select set_eq($$select title from notifications where type = 'expense_payment_changed' and user_id = pg_temp.uid('m1')$$,
  array['経費の振込額が訂正されました', '経費の振込の記録が取り消されました'], '振込の訂正・取消を申請者に知らせる');
select is((select count(*)::int from email_outbox where template = 'expense_payment_changed'), 2, '振込の訂正・取消はメールでも知らせる');
select pg_temp.login('t1', 'aal2');

-- 承認額を下げて振込済みになったら「振込完了」を知らせる
select change_approved_amount(pg_temp.e('a'), 2, '実費に合わせる');
select is(pg_temp.st('a'), 'paid', '承認額を振込済みの額まで下げると振込済みになる');
select pg_temp.logout();
select is((select count(*)::int from notifications where type = 'expense_amount_changed' and user_id = pg_temp.uid('m1')), 1, '承認額の変更を申請者に知らせる');
select is((select count(*)::int from notifications where type = 'expense_paid' and user_id = pg_temp.uid('m1')), 2, '承認額の変更で振込済みになっても振込完了を知らせる');
select pg_temp.login('t1', 'aal2');

-- 自己承認
select save_my_bank_account(repeat('A', 60), 1::smallint, '9999');
insert into ctx select 'self', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 100, null);
select submit_expense(pg_temp.e('self'));
select approve_expense(pg_temp.e('self'), 100, null, 1);
select ok((select is_self_approved from expense_requests where id = pg_temp.e('self')), '自己承認に印が付く');
insert into ctx select 'self2', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 100, null);
select submit_expense(pg_temp.e('self2'));
select pg_temp.login('ad', 'aal2');
select ok(exists (select 1 from audit_logs where action = 'expense.self_approve'), '操作履歴に自己承認が残る');
select is((select count(*)::int from notifications where type = 'expense_self_approved'), 1, 'ほかの会計担当者・管理者に通知');
select update_settings(false, 4::smallint);
select pg_temp.login('t1', 'aal2');
select throws_ok($$select approve_expense(pg_temp.e('self2'), 100, null, 1)$$, '自分の申請は承認できません（設定で禁止されています）', '設定で禁止できる');

-- 領収書は5枚まで
select pg_temp.logout();
insert into ctx values ('r', gen_random_uuid());
select pg_temp.login('m2');
insert into ctx select 'b', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 100, null);
select pg_temp.logout();
select register_receipt(pg_temp.uid('m2'), pg_temp.e('b'), pg_temp.uid('m2') || '/' || pg_temp.e('b') || '/' || i || '.png', 'image/png', 10, 'a.png') from generate_series(1, 5) i;
select throws_ok($$select register_receipt(pg_temp.uid('m2'), pg_temp.e('b'), pg_temp.uid('m2') || '/' || pg_temp.e('b') || '/6.png', 'image/png', 10, 'a.png')$$, '添付できるのは5枚までです', '6枚目は拒否');
select throws_ok($$select register_receipt(pg_temp.uid('m1'), pg_temp.e('b'), 'x/y/z.png', 'image/png', 10, 'a.png')$$, '申請が見つかりません', '他人の申請には添付できない');

-- Storage の領収書：会計担当者は提出された申請のものだけ読める（下書きは読めない）
select pg_temp.login('m2');
insert into ctx select 'draft', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 500, null);
insert into ctx select 'sub', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 600, null);
select submit_expense(pg_temp.e('sub'));
select pg_temp.logout();
insert into storage.objects (bucket_id, name) values
  ('receipts', pg_temp.uid('m2') || '/' || pg_temp.e('draft') || '/x.jpg'),
  ('receipts', pg_temp.uid('m2') || '/' || pg_temp.e('sub') || '/y.jpg');
select pg_temp.login('t1', 'aal2');
select is((select string_agg(split_part(name, '/', 3), ',' order by name) from storage.objects where bucket_id = 'receipts' and name like pg_temp.uid('m2') || '/%'), 'y.jpg', '会計担当者は下書きの領収書を読めない');
select pg_temp.login('t1', 'aal1');
select is((select count(*)::int from storage.objects where bucket_id = 'receipts' and name like pg_temp.uid('m2') || '/%'), 0, 'aal1 の会計担当者は領収書を読めない');
select pg_temp.login('m2');
select is((select count(*)::int from storage.objects where bucket_id = 'receipts'), 2, '本人は下書きも含めて自分の領収書を読める');
select pg_temp.login('m1');
select is((select count(*)::int from storage.objects where bucket_id = 'receipts' and name like pg_temp.uid('m2') || '/%'), 0, 'ほかの会員の領収書は読めない');

select * from finish();
rollback;
