-- ほかのテストで直接確かめていなかった関数：通知の既読、プロフィール、区分の設定、通知先の戻し、
-- 振込の履歴、添付の取り外し、サーバー専用の関数、画像の消去の印、ログインの記録、メールの送信結果
begin;
\ir _helpers.inc
select no_plan();
create function pg_temp.e(p text) returns uuid language sql as $$ select v from ctx where k = p $$;

-- 準備：m1 の申請（領収書2枚）を提出 → 承認 → 一部振込。通知も作られる
select pg_temp.login('m1');
select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'e', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1000, null);
select pg_temp.logout();
insert into ctx select 'r1', register_receipt(pg_temp.uid('m1'), pg_temp.e('e'), pg_temp.uid('m1') || '/' || pg_temp.e('e') || '/r1.jpg', 'image/jpeg', 10, 'r1.jpg');
insert into ctx select 'r2', register_receipt(pg_temp.uid('m1'), pg_temp.e('e'), pg_temp.uid('m1') || '/' || pg_temp.e('e') || '/r2.jpg', 'image/jpeg', 10, 'r2.jpg');
select pg_temp.login('m1');
select submit_expense(pg_temp.e('e'));

-- 添付の取り外し
select pg_temp.login('m2');
select throws_ok($$select remove_receipt(pg_temp.e('r1'))$$, null, null, '他人の申請の領収書は外せない');
select pg_temp.logout();
select ok((select removed_at is null from expense_receipts where id = pg_temp.e('r1')), '他人が外そうとしても領収書は残る');
select pg_temp.login('m1');
select lives_ok($$select remove_receipt(pg_temp.e('r2'))$$, '申請済みの間は本人が領収書を外せる');
select is((select max(revision_no) from expense_request_revisions where request_id = pg_temp.e('e')), 2, '申請済みで外すと控えが増える');
select is((select count(*)::int from expense_receipts where request_id = pg_temp.e('e') and removed_at is null), 1, '外した領収書は一覧から消える（行は残る）');

select pg_temp.login('t1', 'aal2');
select review_expense(pg_temp.e('e'));
select approve_expense(pg_temp.e('e'), 1000, null, (select max(revision_no) from expense_request_revisions where request_id = pg_temp.e('e')));
select record_expense_payment(pg_temp.e('e'), pg_temp.today(), 400, 'gap-p1');
select pg_temp.login('m1');
select throws_ok($$select remove_receipt(pg_temp.e('r1'))$$, 'この申請の添付は変更できません', '承認後は領収書を外せない');

-- 振込の履歴と振込済みの合計：本人と aal2 の会計担当者だけ
select pg_temp.login('m1');
select is((select count(*)::int from expense_payment_history(pg_temp.e('e'))), 1, '本人は自分の振込の履歴を読める');
select is((select paid from expense_paid_totals(array[pg_temp.e('e')])), 400, '本人は振込済みの合計を読める');
select pg_temp.login('m2');
select is((select count(*)::int from expense_payment_history(pg_temp.e('e'))), 0, '他人の振込の履歴は読めない');
select is((select count(*)::int from expense_paid_totals(array[pg_temp.e('e')])), 0, '他人の振込済みの合計は読めない');
select pg_temp.login('t2');
select is((select count(*)::int from expense_payment_history(pg_temp.e('e'))), 0, 'aal1 の会計担当者は振込の履歴を読めない');
select pg_temp.login('t2', 'aal2');
select is((select amount from expense_payment_history(pg_temp.e('e'))), 400, 'aal2 の会計担当者は振込の履歴を読める');

-- 通知の既読：自分の通知だけを既読にできる
select pg_temp.logout();
insert into ctx select 'nt', id from notifications where user_id = pg_temp.uid('m1') order by created_at limit 1;
select ok((select count(*) from notifications where user_id = pg_temp.uid('m1') and read_at is null) >= 2, '前提：m1 に未読の通知が2件以上ある');
select pg_temp.login('m2');
select mark_notifications_read(pg_temp.e('nt'));
select mark_notifications_read(null);
select pg_temp.logout();
select is((select read_at from notifications where id = pg_temp.e('nt')), null, '他人の通知は既読にできない（ID を指定しても、すべてでも）');
select pg_temp.login('m1');
select mark_notifications_read(pg_temp.e('nt'));
select pg_temp.logout();
select ok((select read_at is not null from notifications where id = pg_temp.e('nt')), '指定した通知を既読にできる');
select ok((select count(*) from notifications where user_id = pg_temp.uid('m1') and read_at is null) > 0, '指定しなかった通知は未読のまま');
select pg_temp.login('m1');
select mark_notifications_read(null);
select pg_temp.logout();
select is((select count(*)::int from notifications where user_id = pg_temp.uid('m1') and read_at is null), 0, 'まとめて既読にできる');

-- プロフィール：本人の分だけ。氏名は必須
select pg_temp.login('m1');
select throws_ok($$select update_my_profile('   ', '2年', '10期')$$, '氏名を入力してください', '氏名は空欄にできない');
select lives_ok($$select update_my_profile('  新しい 名前 ', ' ', '10期')$$, '本人はプロフィールを変えられる');
select pg_temp.logout();
select is((select full_name || '/' || coalesce(grade, '(なし)') || '/' || cohort from profiles where id = pg_temp.uid('m1')), '新しい 名前/(なし)/10期', '前後の空白を除き、空欄は未設定として保存する');
select is((select full_name from profiles where id = pg_temp.uid('m2')), 'テスト m2', 'ほかの会員のプロフィールは変わらない');
update profiles set status = 'suspended' where id = pg_temp.uid('m2');
select pg_temp.login('m2');
select throws_ok($$select update_my_profile('停止中', null, null)$$, '42501', null, '停止中はプロフィールを変えられない');
select throws_ok($$select log_login()$$, '42501', null, '停止中はログインの記録を残せない');
select pg_temp.logout();
update profiles set status = 'active' where id = pg_temp.uid('m2');

-- ログインの記録
select pg_temp.login('m1');
select log_login();
select pg_temp.logout();
select is((select count(*)::int from audit_logs where actor_id = pg_temp.uid('m1') and action = 'auth.login'), 1, 'ログインは操作履歴に残る');

-- 通知先メールを本人が戻す：変更前のアドレスに知らせ、操作履歴に残す
select pg_temp.login('t1', 'aal2');
select set_member_notify_email(pg_temp.uid('m1'), 'gap-old@example.com');
select pg_temp.login('m1');
select reset_my_notify_email();
select pg_temp.logout();
select is((select notify_email from profiles where id = pg_temp.uid('m1')), null, '本人は通知先をログイン用アドレスに戻せる');
select is((select count(*)::int from email_outbox where to_address = 'gap-old@example.com' and template = 'notify_email_changed'), 1, '戻すと、変更前の通知先に知らせる');
select ok(exists (select 1 from audit_logs where actor_id = pg_temp.uid('m1') and action = 'member.notify_email' and before->>'email' = 'gap-old@example.com'), '戻した操作は操作履歴に残る');

-- 区分の設定：aal2 の管理者だけ
select pg_temp.login('t1', 'aal2');
select throws_ok($$select save_category(null, 'income', '新しい収入', false, true)$$, '42501', null, '会計担当者は区分を追加できない');
select pg_temp.login('ad');
select throws_ok($$select save_category(null, 'income', '新しい収入', false, true)$$, '42501', null, 'aal1 の管理者は区分を追加できない');
select pg_temp.login('ad', 'aal2');
select throws_ok($$select save_category(null, 'income', '  ', false, true)$$, '名前を入力してください', '区分の名前は必須');
select throws_ok($$select save_category(null, 'income', '三田祭', false, true)$$, '同じ名前の区分がすでにあります', '同じ種類に同じ名前の区分は作れない');
select lives_ok($$select save_category(null, 'income', ' 新しい収入 ', true, true)$$, '管理者は区分を追加できる');
select is((select requires_project::text || '/' || is_active::text from categories where kind = 'income' and name = '新しい収入'), 'false/true', '経費の区分以外は「プロジェクト名が必要」にならない');
select is((select sort_order from categories where kind = 'income' and name = '新しい収入'), (select max(sort_order) from categories where kind = 'income'), '追加した区分は最後に並ぶ');
select ok(exists (select 1 from audit_logs where action = 'settings.category' and actor_id = pg_temp.uid('ad')), '区分の変更は操作履歴に残る');
select pg_temp.logout();
update categories set is_active = false where kind = 'collection_purpose' and name <> '館林訪問';
select pg_temp.login('ad', 'aal2');
select throws_ok($$select save_category(pg_temp.cat('collection_purpose', '館林訪問'), 'collection_purpose', '館林訪問', false, false)$$, '最後の区分は無効にできません', '有効な区分が1つだけなら無効にできない');
select throws_ok($$select save_category(gen_random_uuid(), 'income', 'x', false, true)$$, '区分が見つかりません', 'ない区分は変えられない');

-- サーバー（secret key）だけが呼ぶ関数は、ログイン中の会員からは呼べない
select pg_temp.login('t1', 'aal2');
select throws_ok($$select claim_emails(10)$$, '42501', null, '会員はメールの送信待ちを取り出せない');
select throws_ok($$select finish_email(gen_random_uuid(), 'sent', null)$$, '42501', null, '会員はメールの送信結果を書き込めない');
select throws_ok($$select register_receipt(pg_temp.uid('t1'), pg_temp.e('e'), 'x', 'image/jpeg', 1, 'x.jpg')$$, '42501', null, '会員は領収書の記録を直接作れない');
select throws_ok($$select register_proof(pg_temp.uid('t1'), gen_random_uuid(), 'x')$$, '42501', null, '会員は送金報告の画像を直接登録できない');
select throws_ok($$select register_manual_receipt(pg_temp.uid('t1'), gen_random_uuid(), 'x')$$, '42501', null, '会員は手動支出の領収書を直接登録できない');
select throws_ok($$select request_notify_email_change(pg_temp.uid('t1'), 'a@example.com', repeat('a', 64))$$, '42501', null, '会員は通知先の確認トークンを直接登録できない');
select pg_temp.logout();

-- メールの送信結果：失敗は5回目までやり直し、送れたら送信日時を残す
insert into email_outbox (id, to_address, template, attempts, status) values
  ('20000000-0000-4000-8000-000000000001', 'a@example.com', 't', 1, 'sending'),
  ('20000000-0000-4000-8000-000000000002', 'b@example.com', 't', 5, 'sending'),
  ('20000000-0000-4000-8000-000000000003', 'c@example.com', 't', 1, 'sending');
select finish_email('20000000-0000-4000-8000-000000000001', 'error', repeat('x', 400));
select finish_email('20000000-0000-4000-8000-000000000002', 'error', 'smtp');
select finish_email('20000000-0000-4000-8000-000000000003', 'sent', null);
select is((select status || '/' || length(last_error) from email_outbox where id = '20000000-0000-4000-8000-000000000001'), 'pending/300', '4回目までの失敗は送信待ちに戻し、エラーは300文字までにする');
select is((select status from email_outbox where id = '20000000-0000-4000-8000-000000000002'), 'failed', '5回目の失敗で「失敗」にする');
select ok((select status = 'sent' and sent_at is not null from email_outbox where id = '20000000-0000-4000-8000-000000000003'), '送れたら送信済みにし、送信日時を残す');

-- 保管期間を過ぎた画像の消去の印：管理者だけ、期間を過ぎたものだけ
update expense_requests set used_on = '2015-05-01' where id = pg_temp.e('e');
select pg_temp.login('t1', 'aal2');
select throws_ok($$select mark_images_purged(array[(select storage_path from expense_receipts where id = pg_temp.e('r1'))])$$, '42501', null, '会計担当者は画像の消去の印を付けられない');
select pg_temp.login('ad', 'aal2');
select ok(exists (select 1 from list_expired_images() where path = (select storage_path from expense_receipts where id = pg_temp.e('r1'))), '保管期間を過ぎた領収書は一覧に出る');
select is(mark_images_purged(array['not-expired/path.jpg']), 0, '期間を過ぎていない（ない）画像には印を付けない');
select is(mark_images_purged(array[(select storage_path from expense_receipts where id = pg_temp.e('r1'))]), 1, '期間を過ぎた画像には印を付けられる');
select pg_temp.logout();
select ok((select purged_at is not null from expense_receipts where id = pg_temp.e('r1')), '印を付けた領収書は消去済みになる');
select ok(exists (select 1 from audit_logs where action = 'images.purge' and after->>'count' = '1'), '画像の消去は件数だけ操作履歴に残る');

select * from finish();
rollback;
