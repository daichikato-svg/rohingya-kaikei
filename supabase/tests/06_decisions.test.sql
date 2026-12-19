-- 2026-12-19 の決定事項（docs/requirements.md）を DB で確かめる
begin;
\ir _helpers.inc
select no_plan();
create function pg_temp.e(p text) returns uuid language sql as $$ select v from ctx where k = p $$;
create function pg_temp.rev(p text) returns integer language sql as $$ select max(revision_no) from expense_request_revisions where request_id = pg_temp.e(p) $$;
create function pg_temp.notes(p_who text, p_type text) returns integer language sql as $$ select count(*)::int from notifications where user_id = pg_temp.uid(p_who) and type = p_type $$;
create function pg_temp.mails(p_template text) returns integer language sql as $$ select count(*)::int from email_outbox where template = p_template $$;

-- #13 承認後・振込前の取消 ------------------------------------------------------
select pg_temp.login('m1');
select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'x', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1200, null);
select submit_expense(pg_temp.e('x'));
select pg_temp.login('t1', 'aal2');
select approve_expense(pg_temp.e('x'), 1200, null, pg_temp.rev('x'));
select return_expense(pg_temp.e('x'), '二重の申請でした');
select is((select status::text || '/' || coalesce(approved_amount::text, 'null') from expense_requests where id = pg_temp.e('x')), 'returned/null', '振込前の承認済み申請は差し戻せ、承認額は外れる');
select pg_temp.logout();
select is(pg_temp.notes('m1', 'expense_returned'), 1, '承認後の差し戻しを申請者に知らせる');
select pg_temp.login('m1');
select submit_expense(pg_temp.e('x'));
select pg_temp.login('t1', 'aal2');
select approve_expense(pg_temp.e('x'), 1200, null, pg_temp.rev('x'));
select throws_ok($$select delete_expense(pg_temp.e('x'), '  ')$$, '理由を入力してください', '取消（削除）は理由が必須');
select lives_ok($$select delete_expense(pg_temp.e('x'), '誤って承認したため')$$, '振込前の承認済み申請は削除できる');
select pg_temp.logout();
select ok((select deleted_at is not null and status <> 'approved' and approved_amount is null from expense_requests where id = pg_temp.e('x')), '削除した申請は承認済みのままにしない');
select is((select count(*)::int from audit_logs where action = 'expense.delete' and target_id = pg_temp.e('x')::text and after ->> 'reason' = '誤って承認したため'), 1, '取消の理由が操作履歴に残る');
select is((select body from notifications where user_id = pg_temp.uid('m1') and type = 'expense_cancelled'), '承認済みの経費申請が取り消されました。理由：誤って承認したため', '申請者にサイト内で理由を知らせる');
select ok((select count(*) = 1 and bool_and(payload ->> 'body' not like '%誤って承認%') from email_outbox where template = 'expense_cancelled'), 'メールでも知らせるが、理由は載せない');
select is((select coalesce(sum(signed_amount), 0)::int from accounting_transactions where expense_request_id = pg_temp.e('x')), 0, '取消しても台帳には何も記録されない');
select pg_temp.login('t1', 'aal1');
select throws_ok($$select return_expense(pg_temp.e('x'), 'x')$$, '42501', null, 'aal1 では取消できない');

-- #14 徴収依頼の編集 -------------------------------------------------------------
select pg_temp.login('t1', 'aal2');
insert into ctx select 'c', create_collection(pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 500, 'PayPay: xxx', null, array[pg_temp.uid('m1'), pg_temp.uid('m2')], 'c06');
select update_collection(pg_temp.e('c'), pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 500, 'PayPay: xxx', null, array[pg_temp.uid('m1'), pg_temp.uid('m2')]);
select pg_temp.logout();
select is(pg_temp.notes('m1', 'collection_updated'), 0, '内容を変えない編集では知らせない');
select pg_temp.login('t1', 'aal2');
select update_collection(pg_temp.e('c'), pg_temp.cat('collection_purpose', '館林訪問'), '2026-05-10', 600, 'PayPay: yyy', null, array[pg_temp.uid('m1'), pg_temp.uid('m2'), pg_temp.uid('t2')]);
select pg_temp.logout();
select is(pg_temp.notes('m1', 'collection_updated') + pg_temp.notes('m2', 'collection_updated'), 2, '内容を変えたら、すでに対象の会員全員に知らせる');
select is(pg_temp.notes('t2', 'collection_updated') || '/' || pg_temp.notes('t2', 'collection_created'), '0/1', '新しく加えた会員には「新しい依頼」だけを知らせる');
select is(pg_temp.mails('collection_updated'), 2, '変更はメールでも知らせる');

-- #27 通知先メールを直せる相手 ---------------------------------------------------
select pg_temp.login('t1', 'aal2');
select throws_ok($$select set_member_notify_email(pg_temp.uid('ad'), 'x@example.com')$$, '会計担当者と管理者の通知先を直せるのは管理者だけです', '会計担当者は管理者の通知先を直せない');
select throws_ok($$select set_member_notify_email(pg_temp.uid('t2'), 'x@example.com')$$, '会計担当者と管理者の通知先を直せるのは管理者だけです', '会計担当者はほかの会計担当者の通知先を直せない');
select lives_ok($$select set_member_notify_email(pg_temp.uid('m2'), 'm2@example.com')$$, '会計担当者は一般会員の通知先を直せる');
select pg_temp.login('ad', 'aal2');
select lives_ok($$select set_member_notify_email(pg_temp.uid('t2'), 't2@example.com')$$, '管理者は会計担当者の通知先を直せる');

-- #28 退会による降格を、ほかの管理者に知らせる -------------------------------------
select pg_temp.login('ad', 'aal2');
select set_member_status(pg_temp.uid('t2'), 'withdrawn');
select pg_temp.logout();
select is((select role::text from user_roles where user_id = pg_temp.uid('t2')), 'member', '退会で権限は一般会員に戻る');
select is(pg_temp.notes('ad', 'role_changed'), 1, '退会による降格を管理者に知らせる（権限の変更と同じく、操作した管理者にも）');
select pg_temp.logout();
update user_roles set role = 'admin' where user_id = pg_temp.uid('m2');
select pg_temp.login('ad', 'aal2');
select set_member_status(pg_temp.uid('t1'), 'withdrawn');
select pg_temp.logout();
select is(pg_temp.notes('m2', 'role_changed'), 1, '退会による降格を、ほかの管理者に知らせる');

-- #15 退会した会員には、通知もメールも送らない ---------------------------------------
select private.notify(pg_temp.uid('t1'), 'test', 't', 'b', '/', true);
select is((select count(*)::int from notifications where user_id = pg_temp.uid('t1') and type = 'test') + pg_temp.mails('test'), 0, '退会した会員には通知もメールも送らない');
select private.notify(pg_temp.uid('m1'), 'test', 't', 'b', '/', true);
select is(pg_temp.mails('test'), 1, '利用中の会員には送る');

-- 送り終えたメールは90日で消す
insert into email_outbox (to_address, template, status, created_at) values
  ('a@example.com', 'old_sent', 'sent', now() - interval '91 days'), ('a@example.com', 'old_failed', 'failed', now() - interval '91 days'),
  ('a@example.com', 'old_pending', 'pending', now() - interval '91 days'), ('a@example.com', 'new_sent', 'sent', now() - interval '89 days');
select is(purge_old_emails() >= 2, true, '90日を過ぎた送信済み・失敗のメールを消す');
select is((select string_agg(template, ',' order by template) from email_outbox where template in ('old_sent', 'old_failed', 'old_pending', 'new_sent')), 'new_sent,old_pending', '送信待ちと90日以内のものは残す');
select pg_temp.login('m1');
select throws_ok($$select purge_old_emails()$$, '42501', null, '会員はメールの記録を消せない');

-- #31 送れなかったメールの一覧 --------------------------------------------------
select pg_temp.logout();
insert into email_outbox (to_address, template, payload, status, attempts, last_error)
values ('secret-addr@example.com', 'x', '{"name": "架空 花子", "title": "経費申請が差し戻されました"}', 'failed', 5, '550 5.1.1 <secret-addr@example.com>: Recipient address rejected');
select pg_temp.login('ad', 'aal2');
select is((select member_name || '/' || title || '/' || attempts from list_failed_emails() where last_error like '550%'), '架空 花子/経費申請が差し戻されました/5', '送れなかったメールの会員名・件名・回数が分かる');
select ok((select bool_and(last_error not like '%secret-addr%') from list_failed_emails()), 'エラー文の中のアドレスは伏せる');
select pg_temp.login('m1');
select throws_ok($$select * from list_failed_emails()$$, '42501', null, '一般会員は見られない');
select pg_temp.login('ad', 'aal1');
select throws_ok($$select * from list_failed_emails()$$, '42501', null, 'aal1 では見られない');

-- #28・#12 認証アプリの記録と、管理者による解除 ---------------------------------------
select pg_temp.login('m1');
select throws_ok($$select log_mfa_change(pg_temp.uid('m1'), pg_temp.uid('m1'), 'remove')$$, '42501', null, '会員は認証アプリの記録を自分で書けない');
select pg_temp.logout();
select log_mfa_change(pg_temp.uid('m1'), pg_temp.uid('m1'), 'enroll');
select log_mfa_change(pg_temp.uid('m1'), pg_temp.uid('m1'), 'remove');
select is((select string_agg(action, ',' order by id) from audit_logs where target_id = pg_temp.uid('m1')::text and action like 'mfa.%'), 'mfa.enroll,mfa.remove', '認証アプリの登録と削除を操作履歴に残す');
select is(pg_temp.mails('mfa_removed'), 1, '削除したら本人にメールで知らせる');
select pg_temp.login('m2', 'aal1');
select throws_ok($$select assert_can_reset_mfa(pg_temp.uid('m1'))$$, '42501', null, 'aal1 の管理者は解除できない');
select pg_temp.login('m2', 'aal2');
select throws_ok($$select assert_can_reset_mfa(pg_temp.uid('m2'))$$, '自分の登録は、マイページの「二段階認証の設定」から外してください', '自分の登録はここでは解除しない');
select lives_ok($$select assert_can_reset_mfa(pg_temp.uid('m1'))$$, 'aal2 の管理者はほかの会員の登録を解除できる');
select pg_temp.login('m1', 'aal2');
select throws_ok($$select assert_can_reset_mfa(pg_temp.uid('m2'))$$, '42501', null, '一般会員は解除できない');
select pg_temp.logout();
select log_mfa_change(pg_temp.uid('m2'), pg_temp.uid('m1'), 'reset');
select is(pg_temp.notes('m1', 'mfa_removed'), 1, '管理者が解除したら、本人に通知とメールで知らせる');

-- #19 新規登録のログイン方法 ------------------------------------------------------
select pg_temp.logout();
select lives_ok($$insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data) values (gen_random_uuid(), 'authenticated', 'authenticated', 'pgtap-google@keio.jp', now(), '{"provider": "google"}')$$, 'Google での登録はできる');
delete from private.dev_flags;
select throws_ok($$insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data) values (gen_random_uuid(), 'authenticated', 'authenticated', 'pgtap-mail@keio.jp', now(), '{"provider": "email"}')$$, 'Google 以外の方法では登録できません', 'クラウド（目印なし）では Email での登録をトリガーでも止める');
select lives_ok($$insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data) values (gen_random_uuid(), 'authenticated', 'authenticated', 'pgtap-google2@keio.jp', now(), '{"provider": "google"}')$$, 'クラウドでも Google での登録はできる');

select * from finish();
rollback;
