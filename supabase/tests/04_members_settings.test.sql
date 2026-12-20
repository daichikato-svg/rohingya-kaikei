begin;
\ir _helpers.inc
select no_plan();

select pg_temp.login('t1', 'aal2');
select throws_ok($$select set_member_status(pg_temp.uid('ad'), 'suspended')$$, '会計担当者と管理者の状態を変えられるのは管理者だけです', '会計担当者は管理者を止められない');
select throws_ok($$select set_member_status(pg_temp.uid('t2'), 'suspended')$$, '会計担当者と管理者の状態を変えられるのは管理者だけです', '会計担当者は会計担当者を止められない');

select pg_temp.login('ad', 'aal1');
select throws_ok($$select set_member_role(pg_temp.uid('m1'), 'treasurer')$$, '42501', null, 'aal1 の管理者は権限を変えられない');
select pg_temp.login('ad', 'aal2');
select throws_ok($$select set_member_role(pg_temp.uid('ad'), 'member')$$, '最後の管理者は変更できません。先に別の管理者を指定してください', '最後の管理者は降格できない');
select throws_ok($$select set_member_status(pg_temp.uid('ad'), 'suspended')$$, '最後の管理者は変更できません。先に別の管理者を指定してください', '最後の管理者は停止できない');
select throws_ok($$select set_member_status(pg_temp.uid('ad'), 'withdrawn')$$, '最後の管理者は変更できません。先に別の管理者を指定してください', '最後の管理者は退会できない');
select set_member_role(pg_temp.uid('t1'), 'admin');
select set_member_status(pg_temp.uid('t1'), 'suspended');
select throws_ok($$select set_member_role(pg_temp.uid('ad'), 'member')$$, '最後の管理者は変更できません。先に別の管理者を指定してください', '停止中の管理者は数えない');
select set_member_status(pg_temp.uid('t1'), 'active');
select lives_ok($$select set_member_role(pg_temp.uid('t1'), 'treasurer')$$, 'ほかに管理者がいれば降格できる');
-- 管理者の人数に上限はない（2人以上を勧める。#17）
select lives_ok($$select set_member_role(pg_temp.uid('t1'), 'admin'); select set_member_role(pg_temp.uid('t2'), 'admin')$$, '管理者は3人以上にもできる');
select is((select count(*)::int from user_roles where role = 'admin'), 3, '管理者が3人になる');
select set_member_role(pg_temp.uid('t2'), 'treasurer');
select set_member_role(pg_temp.uid('t1'), 'treasurer');
select throws_ok($$select set_member_role(pg_temp.uid('ad'), 'treasurer')$$, '最後の管理者は変更できません。先に別の管理者を指定してください', '1人に戻れば、また外せない');

-- 退会
select pg_temp.login('m1'); select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'e', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 300, null);
select submit_expense((select v from ctx where k = 'e'));
select pg_temp.login('t1', 'aal2');
select approve_expense((select v from ctx where k = 'e'), 300, null, 1);
select throws_ok($$select set_member_status(pg_temp.uid('m1'), 'withdrawn')$$, '振込待ちの経費があるため退会処理できません', '振込待ちがあると退会できない');
select record_expense_payment((select v from ctx where k = 'e'), pg_temp.today(), 300, 'k');
select set_member_status(pg_temp.uid('m1'), 'withdrawn');
select is((select count(*)::int from bank_accounts where user_id = pg_temp.uid('m1')), 0, '退会で口座情報が消える');
select is((select count(*)::int from expense_requests where applicant_id = pg_temp.uid('m1')), 1, '会計の記録は残る');
select throws_ok($$select set_member_status(pg_temp.uid('m1'), 'active')$$, '退会した会員の状態は変更できません', '退会は元に戻せない');
select throws_ok($$select create_collection(pg_temp.cat('collection_purpose', 'その他'), pg_temp.today(), 500, 'x', null, array[pg_temp.uid('m1')], 'k')$$, '利用中でない会員は対象にできません', '利用中でない会員は徴収の対象にできない');

-- 通知先メール
select pg_temp.login('m2');
select throws_ok($$select request_notify_email_change(pg_temp.uid('m2'), 'x@example.com', repeat('a', 64))$$, '42501', null, '会員は確認用トークンを自分で登録できない');
select throws_ok($$select confirm_notify_email_change(repeat('a', 64))$$, '42501', null, '確認はサーバーだけ');
select pg_temp.logout();
select throws_ok($$select request_notify_email_change(pg_temp.uid('m2'), 'not-an-email', repeat('a', 64))$$, 'メールアドレスの形式が正しくありません', '形式の正しくないアドレスは登録できない');
select throws_ok($$select request_notify_email_change(pg_temp.uid('m1'), 'x@example.com', repeat('a', 64))$$, '42501', null, '退会した会員は登録できない');
select lives_ok($$select request_notify_email_change(pg_temp.uid('m2'), 'New@Example.com', repeat('a', 64))$$, 'サーバーは登録できる');
select is((select notify_email from profiles where id = pg_temp.uid('m2')), null, '確認するまで変わらない');
select ok(not confirm_notify_email_change('wrong'), '違うトークンでは変わらない');
select ok(confirm_notify_email_change(repeat('a', 64)) and not confirm_notify_email_change(repeat('a', 64)), 'リンクは1回だけ使える');
select is((select notify_email from profiles where id = pg_temp.uid('m2')), 'new@example.com', '確認すると切り替わる');
select is((select to_address from email_outbox where template = 'notify_email_changed'), 'pgtap-m2@keio.jp', '元のアドレスに知らせる');

-- ログイン用アドレス
select throws_ok($$update auth.users set email = 'other@keio.jp' where id = pg_temp.uid('m2')$$, 'ログイン用アドレスは管理者だけが変更できます', '本人が Auth API で変えられない');
select pg_temp.login('ad', 'aal2');
select throws_ok($$select approve_login_email_change(pg_temp.uid('m2'), 'a@gmail.com')$$, '@keio.jp のアドレスを入力してください', 'keio.jp 以外には変えられない');
select approve_login_email_change(pg_temp.uid('m2'), 'other@keio.jp');
select pg_temp.logout();
select is((select count(*)::int from audit_logs where action = 'member.login_email'), 0, '承認しただけでは、変更したと記録しない');
update auth.users set email = 'other@keio.jp' where id = pg_temp.uid('m2');
select is((select login_email from profiles where id = pg_temp.uid('m2')), 'other@keio.jp', '管理者の承認後に変わる');
select is((select actor_id::text || ' ' || (after ->> 'email') from audit_logs where action = 'member.login_email'), pg_temp.uid('ad')::text || ' other@keio.jp', '実際に変わったときに、承認した管理者の操作として記録する');

-- メールの送信待ち
select is((select count(*)::int from claim_emails(1000) c) > 0 and (select count(*)::int from claim_emails(1000)) = 0, true, '同じメールを2回取り出さない');
update email_outbox set claimed_at = now() - interval '11 minutes', attempts = 5 where id = (select id from email_outbox where status = 'sending' limit 1);
select is((select count(*)::int from claim_emails(1000)), 0, '5回目の送信中に止まったメールは拾い直さない');
select is((select count(*)::int from email_outbox where status = 'failed' and attempts = 5), 1, '5回目の送信中に止まったメールは「失敗」になる');

-- 会計年度
select is(fiscal_year_of('2026-03-31') || '/' || fiscal_year_of('2026-04-01'), '2025/2026', '4月始まり');
select pg_temp.login('ad', 'aal2');
select update_settings(true, 10::smallint);
select pg_temp.logout();
select is(fiscal_year_start(fiscal_year_of(pg_temp.today())), make_date(fiscal_year_of(pg_temp.today()), 4, 1), '今の年度の開始は変わらない');
select is(extract(month from fiscal_year_start(fiscal_year_of(pg_temp.today()) + 2))::int, 10, '次の年度から変わる');
select is((select count(*)::int from generate_series('2024-01-01'::timestamp, '2030-12-31', '1 day') d where not d::date between fiscal_year_start(fiscal_year_of(d::date)) and fiscal_year_end(fiscal_year_of(d::date))), 0, '年度の切れ目に抜けや重なりがない');

-- お知らせ
select pg_temp.login('t1', 'aal2');
insert into ctx select 'n', save_notice(null, '重要', '本文', 'important');
select save_notice((select v from ctx where k = 'n'), '重要（修正）', '本文', 'important');
select is((select count(*)::int from notifications where type = 'notice_important'), 1, '重要なお知らせの通知は1回だけ');

select pg_temp.login('ad', 'aal2');
select is((select count(*)::int from list_expired_images()), 0, '期間を過ぎた画像はない');
-- 登録されなかったファイル：1日以上たった未登録のものだけを、管理者だけが見られる
select pg_temp.logout();
insert into storage.objects (bucket_id, name, created_at) values
  ('receipts', 'orphan/old.jpg', now() - interval '2 days'),
  ('receipts', 'orphan/new.jpg', now() - interval '1 hour'),
  ('manual-receipts', 'orphan/old.pdf', now() - interval '3 days');
insert into public.manual_expenses (category_id, title, paid_on, amount, receipt_path, created_by)
  values (pg_temp.cat('manual_expense', '会場費'), '登録済み', pg_temp.today(), 100, 'orphan/old.pdf', pg_temp.uid('ad'));
select pg_temp.login('ad', 'aal2');
select is((select string_agg(bucket || ':' || path, ',') from list_unregistered_files()), 'receipts:orphan/old.jpg', '1日以上たった未登録のファイルだけが対象');
select lives_ok($$select log_unregistered_files_purged(1)$$, '削除の件数を操作履歴に残せる');
select is((select (after ->> 'count') from audit_logs where action = 'images.purge_unregistered'), '1', '操作履歴に件数が残る');
select pg_temp.login('ad', 'aal1');
select throws_ok($$select * from list_unregistered_files()$$, '42501', null, 'aal1 の管理者は見られない');
select pg_temp.login('t1', 'aal2');
select throws_ok($$select * from list_unregistered_files()$$, '42501', null, '会計担当者は見られない');
select * from finish();
rollback;
