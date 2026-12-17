begin;
\ir _helpers.inc
select no_plan();

-- 登録できるのは keio.jp の Google アカウントだけ
select is(hook_before_user_created('{"user":{"email":"a@keio.jp","app_metadata":{"provider":"google"}}}'), '{}'::jsonb, 'keio.jp は登録できる');
select ok(hook_before_user_created('{"user":{"email":"a@gmail.com","app_metadata":{"provider":"google"}}}') ? 'error', 'ほかのドメインは拒否');
select ok(hook_before_user_created('{"user":{"email":"a@keio.jp.evil.com","app_metadata":{"provider":"google"}}}') ? 'error', '似たドメインは拒否');
select ok(hook_before_user_created('{"user":{"email":"a@sub.keio.jp","app_metadata":{"provider":"google"}}}') ? 'error', 'サブドメインは拒否');
select ok(hook_before_user_created('{"user":{"email":"a@keio.jp","app_metadata":{"provider":"email"}}}') ? 'error', 'パスワード登録は拒否');
select ok(hook_before_user_created('{"user":{"email":"a@keio.jp","app_metadata":{"provider":"google"},"user_metadata":{"email_verified":false}}}') ? 'error', '未確認メールは拒否');
select throws_ok($$insert into auth.users (id, email) values (gen_random_uuid(), 'x@gmail.com')$$, 'keio.jp 以外のアカウントは登録できません', 'フックがなくてもDBで拒否');
select is((select status::text || role::text from profiles p join user_roles r on r.user_id = p.id where p.id = pg_temp.uid('m1')), 'activemember', '自動で利用中・一般会員になる');

-- 全テーブルで RLS が有効
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 0, '全テーブルで RLS が有効');
-- 一般利用者に直接の書き込み権限がない
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'), 0, '直接の書き込みは誰にも許可しない');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'), 0, '未ログインは何も読めない');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')), 0, '未ログインは関数を呼べない');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prosecdef and (p.proconfig is null or not 'search_path=""' = any (p.proconfig))), 0, 'security definer は search_path を固定');

-- データを用意
select pg_temp.login('m1');
select lives_ok($$select save_my_bank_account(repeat('A', 60), 1::smallint, '1234')$$, '自分の口座を登録できる');
insert into ctx select 'e1', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1000, null);
insert into ctx select 'draft', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), null, null, null, null, null);
select submit_expense((select v from ctx where k = 'e1'));
select is((select count(*)::int from bank_accounts), 1, '自分の口座は見える');
select is((select count(*)::int from expense_requests), 2, '自分の申請は見える');
select throws_ok($$select ciphertext from bank_accounts$$, '42501', null, '暗号文は直接読めない');
select is((select count(*)::int from reveal_bank_account(pg_temp.uid('m1'))), 1, '自分の口座は関数で取り出せる');

-- 他人
select pg_temp.login('m2');
select is((select count(*)::int from bank_accounts), 0, '他人の口座は見えない');
select is((select count(*)::int from expense_requests), 0, '他人の申請は見えない');
select is((select count(*)::int from profiles), 1, '他人のプロフィールは見えない');
select is((select count(*)::int from user_roles), 1, '他人の権限は見えない');
select throws_ok($$select * from reveal_bank_account(pg_temp.uid('m1'))$$, '42501', null, '他人の口座は取り出せない');
select throws_ok($$select save_expense((select v from ctx where k = 'e1'), pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1, null)$$, '申請が見つかりません', '他人の申請は修正できない');
select throws_ok($$select withdraw_expense((select v from ctx where k = 'e1'))$$, '申請が見つかりません', '他人の申請は取り下げできない');
select is((select count(*)::int from accounting_transactions) + (select count(*)::int from audit_logs) + (select count(*)::int from income_records) + (select count(*)::int from opening_balances), 0, '会計データと操作履歴は見えない');
select throws_ok($$update user_roles set role = 'admin' where user_id = pg_temp.uid('m2')$$, '42501', null, '自分の権限を直接変えられない');
select throws_ok($$update profiles set status = 'active'$$, '42501', null, '状態を直接変えられない');
select throws_ok($$select set_member_role(pg_temp.uid('m2'), 'admin')$$, '42501', null, '権限変更の関数を呼べない');
select throws_ok($$select approve_expense((select v from ctx where k = 'e1'), 1000, null, 1)$$, '42501', null, '一般会員は承認できない');
select throws_ok($$select record_expense_payment((select v from ctx where k = 'e1'), pg_temp.today(), 1000, 'k')$$, '42501', null, '一般会員は振込を記録できない');
select throws_ok($$select report_summary(pg_temp.today(), pg_temp.today(), 'cash')$$, '42501', null, '一般会員は集計を見られない');
select throws_ok($$select create_manual_entry('income', pg_temp.cat('income', '渉外'), 'x', pg_temp.today(), 1, null, 'k')$$, '42501', null, '一般会員は収入を登録できない');
select throws_ok($$select register_receipt(pg_temp.uid('m1'), (select v from ctx where k = 'e1'), 'x', 'image/png', 1, 'x')$$, '42501', null, 'サーバー専用の関数は呼べない');
select throws_ok($$select * from email_outbox$$, '42501', null, 'メールの送信待ちは見えない');

-- aal2 でない会計担当者
select pg_temp.login('t1', 'aal1');
select is((select count(*)::int from expense_requests), 0, 'aal1 の会計担当者には他人の申請が見えない');
select throws_ok($$select approve_expense((select v from ctx where k = 'e1'), 1000, null, 1)$$, '42501', '二段階認証（TOTP）が必要です', 'aal1 では承認できない');
select throws_ok($$select * from reveal_bank_account(pg_temp.uid('m1'))$$, '42501', '二段階認証（TOTP）が必要です', 'aal1 では口座を取り出せない');

select pg_temp.login('t1', 'aal2');
select is((select count(*)::int from expense_requests where applicant_id = pg_temp.uid('m1')), 1, '会計担当者には提出済みの申請だけが見える（下書きは見えない）');
select is((select count(*)::int from reveal_bank_account(pg_temp.uid('m1'))), 1, 'aal2 の会計担当者は口座を取り出せる');
select throws_ok($$select set_member_role(pg_temp.uid('t1'), 'admin')$$, '42501', null, '会計担当者は権限を変えられない');
select is((select count(*)::int from audit_logs), 0, '会計担当者には操作履歴が見えない');

select pg_temp.login('ad', 'aal2');
select is((select count(*)::int from audit_logs where action = 'bank.reveal' and actor_id = pg_temp.uid('t1')), 1, '口座の全桁表示が操作履歴に残る');
select ok(not exists (select 1 from audit_logs where coalesce(before::text, '') || coalesce(after::text, '') ~ '(1234|AAAA)'), '口座情報は操作履歴に入らない');
select throws_ok($$delete from audit_logs$$, '42501', null, '管理者も操作履歴を消せない');

-- 追記のみ（所有者でも書き換えられない）
select pg_temp.logout();
select throws_ok($$update audit_logs set action = 'x'$$, '42501', null, '操作履歴は書き換えられない');
select throws_ok($$delete from audit_logs$$, '42501', null, '操作履歴は消せない');

-- 利用停止
select pg_temp.login('t1', 'aal2');
select lives_ok($$select set_member_status(pg_temp.uid('m1'), 'suspended')$$, '会計担当者は一般会員を停止できる');
select pg_temp.login('m1');
select is((select count(*)::int from profiles) + (select count(*)::int from expense_requests) + (select count(*)::int from bank_accounts) + (select count(*)::int from categories) + (select count(*)::int from notices) + (select count(*)::int from notifications) + (select count(*)::int from expense_status_events), 0, '停止中は何も読めない');
select throws_ok($$select save_expense(null, gen_random_uuid(), null, null, null, null, null)$$, '42501', null, '停止中は申請できない');
select is((select count(*)::int from expense_paid_totals(array[(select v from ctx where k = 'e1')])), 0, '停止中は振込額も見えない');

select * from finish();
rollback;
