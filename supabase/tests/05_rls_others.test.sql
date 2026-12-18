-- 01 で確かめていない表について、他人のデータが見えないこと。回数制限そのものの動き
begin;
\ir _helpers.inc
select no_plan();

-- m1 の申請：提出 → 差し戻し（理由）→ 再提出 → 承認 → 振込。領収書と通知も作られる
select pg_temp.login('m1');
select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'e', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1000, null);
select pg_temp.logout();
select register_receipt(pg_temp.uid('m1'), (select v from ctx where k = 'e'), pg_temp.uid('m1') || '/' || (select v from ctx where k = 'e') || '/r.jpg', 'image/jpeg', 10, 'r.jpg');
select pg_temp.login('m1');
select submit_expense((select v from ctx where k = 'e'));
select pg_temp.login('t1', 'aal2');
select review_expense((select v from ctx where k = 'e'));
select return_expense((select v from ctx where k = 'e'), '個人的な事情の説明');
select pg_temp.login('m1');
select submit_expense((select v from ctx where k = 'e'));
select pg_temp.login('t1', 'aal2');
select review_expense((select v from ctx where k = 'e'));
select approve_expense((select v from ctx where k = 'e'), 1000, null, (select max(revision_no) from expense_request_revisions where request_id = (select v from ctx where k = 'e')));
select record_expense_payment((select v from ctx where k = 'e'), pg_temp.today(), 1000, 'p1');
select create_manual_entry('expense', (select id from categories where kind = 'manual_expense' limit 1), '会場費', pg_temp.today(), 3000, null, 'm1');
insert into ctx select 'n', save_notice(null, '削除するお知らせ', '本文', 'normal');
select delete_notice((select v from ctx where k = 'n'));

-- 前提：本人には見えている（0件で通ってしまわないように）
select pg_temp.login('m1');
select ok((select count(*) from notifications) > 0 and (select count(*) from expense_request_revisions) > 0 and (select count(*) from expense_status_events) > 0
  and (select count(*) from expense_receipts) > 0 and (select count(*) from expense_payments) > 0, '前提：本人には通知・控え・履歴・領収書・振込が見える');

select pg_temp.login('m2');
select is((select count(*)::int from notifications), 0, '他人の通知は見えない');
select is((select count(*)::int from expense_request_revisions), 0, '他人の申請の控えは見えない');
select is((select count(*)::int from expense_status_events), 0, '他人の申請の履歴（差し戻しの理由）は見えない');
select is((select count(*)::int from expense_receipts), 0, '他人の領収書の記録は見えない');
select is((select count(*)::int from expense_payments), 0, '他人の振込は見えない');
select is((select count(*)::int from manual_expenses), 0, '一般会員には手動の支出が見えない');
select is((select count(*)::int from income_records), 0, '一般会員には収入の記録が見えない');
select is((select count(*)::int from opening_balances), 0, '一般会員には期首残高が見えない');
select is((select count(*)::int from notices where id = (select v from ctx where k = 'n')), 0, '削除したお知らせは見えない');

-- 会計担当者でも、他人あての通知は見えない
select pg_temp.login('t2', 'aal2');
select is((select count(*)::int from notifications where user_id = pg_temp.uid('m1')), 0, '会計担当者にも他人の通知は見えない');

-- 回数制限：口座の保存は1時間に10回まで。時間がたてばまた使える
select pg_temp.login('m2');
select lives_ok($$select save_my_bank_account(repeat('B', 60), 1::smallint, '5678') from generate_series(1, 10)$$, '10回までは保存できる');
select throws_ok($$select save_my_bank_account(repeat('B', 60), 1::smallint, '5678')$$, '操作の回数が多すぎます。しばらく待ってからやり直してください', '11回目は回数制限で止まる');
select pg_temp.logout();
update private.rate_limit_events set created_at = now() - interval '61 minutes' where user_id = pg_temp.uid('m2') and action = 'bank.save';
select pg_temp.login('m2');
select lives_ok($$select save_my_bank_account(repeat('B', 60), 1::smallint, '5678')$$, '1時間たてばまた保存できる');
select pg_temp.login('m1');
select lives_ok($$select save_my_bank_account(repeat('A', 60), 1::smallint, '1234')$$, '回数は会員ごとに数える');

-- 認証コードの確認の回数（#25）：会員ごとに15分で10回まで
select pg_temp.login('t2');
select lives_ok($$select note_mfa_attempt() from generate_series(1, 10)$$, '認証コードの確認は10回まで数えられる');
select throws_ok($$select note_mfa_attempt()$$, '操作の回数が多すぎます。しばらく待ってからやり直してください', '11回目の認証コードの確認は止まる');
select pg_temp.logout();
update private.rate_limit_events set created_at = now() - interval '16 minutes' where user_id = pg_temp.uid('t2') and action = 'mfa.verify';
select pg_temp.login('t2');
select lives_ok($$select note_mfa_attempt()$$, '15分たてば、また認証コードを確かめられる');
select pg_temp.login('t1');
select lives_ok($$select note_mfa_attempt()$$, '認証コードの確認の回数は会員ごとに数える');
select pg_temp.logout(); set local role anon;
select throws_ok($$select note_mfa_attempt()$$, '42501', null, '未ログインでは認証コードの回数を数える関数を呼べない');
reset role;

-- アップロード用URLの発行の回数（#26）：サーバーだけが呼べ、会員ごとに1時間で30回まで
select pg_temp.login('m2');
select throws_ok($$select note_upload_request(pg_temp.uid('m2'))$$, '42501', null, '会員はアップロードの回数を数える関数を直接呼べない');
select pg_temp.logout();
select lives_ok($$select note_upload_request(pg_temp.uid('m2')) from generate_series(1, 30)$$, 'アップロード用URLは30回まで発行できる');
select throws_ok($$select note_upload_request(pg_temp.uid('m2'))$$, '操作の回数が多すぎます。しばらく待ってからやり直してください', '31回目のアップロード用URLの発行は止まる');
select lives_ok($$select note_upload_request(pg_temp.uid('m1'))$$, 'アップロードの回数は会員ごとに数える');

-- 会計担当者による通知先メールの変更でも、形式を DB で確かめる（#27）
select pg_temp.login('t1', 'aal2');
select throws_ok($$select set_member_notify_email(pg_temp.uid('m1'), 'a@example.com,b@example.com')$$, 'メールアドレスの形式が正しくありません', 'カンマ区切りの複数の宛先は保存できない');
select throws_ok($$select set_member_notify_email(pg_temp.uid('m1'), 'not-an-address')$$, 'メールアドレスの形式が正しくありません', '形式の正しくないアドレスは保存できない');
select lives_ok($$select set_member_notify_email(pg_temp.uid('m1'), ' New@Example.com ')$$, '正しいアドレスは保存できる');
select is((select notify_email from profiles where id = pg_temp.uid('m1')), 'new@example.com', '前後の空白を除き、小文字で保存する');
select lives_ok($$select set_member_notify_email(pg_temp.uid('m1'), '')$$, '空欄はログイン用アドレスに戻す');
select is((select notify_email from profiles where id = pg_temp.uid('m1')), null, '空欄で戻すと通知先は未設定になる');

select * from finish();
rollback;
