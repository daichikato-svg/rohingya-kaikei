-- 2026-12-19 の決定事項（#82 サイト内通知の保存期間、#71 送れなかったメールから会員の画面へ）
begin;
\ir _helpers.inc
select no_plan();
create function pg_temp.notes(p_who text) returns integer language sql as $$ select count(*)::int from notifications where user_id = pg_temp.uid(p_who) $$;
create function pg_temp.left_titles() returns text language sql as $$
  select string_agg(title, ',' order by title) from notifications where type = 'retention_test' $$;

-- #82 作成から1年で消す（未読も既読も）。ちょうど1年のものは残す -------------------------
insert into notifications (user_id, type, title, body, link, read_at, created_at) values
  (pg_temp.uid('m1'), 'retention_test', 'old_unread', 'b', '/', null, now() - interval '1 year' - interval '1 second'),
  (pg_temp.uid('m1'), 'retention_test', 'old_read', 'b', '/', now(), now() - interval '2 years'),
  (pg_temp.uid('m2'), 'retention_test', 'other_old', 'b', '/', null, now() - interval '400 days'),
  (pg_temp.uid('m1'), 'retention_test', 'just_1y', 'b', '/', null, now() - interval '1 year'),
  (pg_temp.uid('m1'), 'retention_test', 'recent', 'b', '/', null, now() - interval '364 days'),
  (pg_temp.uid('m2'), 'retention_test', 'other_new', 'b', '/', null, now());

select pg_temp.login('m1');
select throws_ok($$select purge_old_notifications()$$, '42501', null, '会員は通知を消す関数を呼べない');
select pg_temp.login('ad', 'aal2');
select throws_ok($$select purge_old_notifications()$$, '42501', null, '管理者もブラウザからは呼べない（サーバーだけ）');
select pg_temp.logout();
select is(pg_temp.left_titles(), 'just_1y,old_read,old_unread,other_new,other_old,recent', '呼ぶまでは消えない');

select is(purge_old_notifications() >= 3, true, '1年を過ぎた通知を消した件数を返す');
select is(pg_temp.left_titles(), 'just_1y,other_new,recent', '1年を過ぎたものは未読・既読・ほかの会員の分も消え、1年以内のものは残る');
select is(purge_old_notifications(), 0, '2回目は何も消さない');

-- #82 退会したら、その会員の通知を消す。ほかの会員の通知・操作履歴は残す -------------------
select private.notify(pg_temp.uid('m2'), 'retention_test', 'm2_live', 'b', '/', false);
select private.notify(pg_temp.uid('m1'), 'retention_test', 'm1_live', 'b', '/', false);
select is(pg_temp.notes('m2') >= 2, true, '退会の前は通知がある');
create temp table before_withdraw as select
  pg_temp.notes('m1') as m1_notes,
  (select count(*) from audit_logs) as logs;

select pg_temp.login('t1', 'aal2');
select set_member_status(pg_temp.uid('m2'), 'suspended');
select pg_temp.logout();
select is(pg_temp.notes('m2') >= 2, true, '利用停止では通知を消さない（再開したら読める）');

select pg_temp.login('t1', 'aal2');
select set_member_status(pg_temp.uid('m2'), 'withdrawn');
select pg_temp.logout();
select is(pg_temp.notes('m2'), 0, '退会したら、その会員の通知を消す');
select is(pg_temp.notes('m1'), (select m1_notes from before_withdraw), 'ほかの会員の通知は消さない');
select ok((select count(*) from audit_logs) > (select logs from before_withdraw), '操作履歴は消さず、退会の記録が増える');
select is((select count(*)::int from audit_logs where action = 'member.withdraw' and target_id = pg_temp.uid('m2')::text), 1, '退会の操作履歴が残る');

-- 退会の処理が失敗したら、通知も消えない（同じトランザクション）
select pg_temp.login('m1');
select save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
insert into ctx select 'x', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1200, null);
select submit_expense((select v from ctx where k = 'x'));
select pg_temp.login('t1', 'aal2');
select approve_expense((select v from ctx where k = 'x'), 1200, null, (select max(revision_no) from expense_request_revisions where request_id = (select v from ctx where k = 'x')));
select pg_temp.logout();
create temp table m1_before as select pg_temp.notes('m1') as n;
select pg_temp.login('t1', 'aal2');
select throws_ok($$select set_member_status(pg_temp.uid('m1'), 'withdrawn')$$, 'P0001', null, '振込待ちがあると退会できない');
select pg_temp.logout();
select is(pg_temp.notes('m1'), (select n from m1_before), '退会できなかったときは通知を消さない');

-- #71 送れなかったメールに会員の id を付ける。宛先のアドレスは返さない ----------------------
select private.enqueue_mail(pg_temp.uid('m1'), 'retention_mail', '経費申請が差し戻されました', 'b', '/');
select is((select user_id from email_outbox where template = 'retention_mail'), pg_temp.uid('m1'), 'メールの記録に宛先の会員を残す');
update email_outbox set status = 'failed', attempts = 5, last_error = '550 <pgtap-m1@keio.jp> rejected' where template = 'retention_mail';
insert into email_outbox (to_address, template, payload, status, attempts, last_error)
values ('nobody@example.com', 'retention_unknown', '{"name": "架空 次郎", "title": "t"}', 'failed', 5, 'x');

select pg_temp.login('t1', 'aal2');
select is((select user_id from list_failed_emails() where title = '経費申請が差し戻されました' and last_error like '550%'), pg_temp.uid('m1'),
  '会計担当者は、送れなかったメールの会員の id を受け取れる');
select is((select count(*)::int from list_failed_emails() where member_name = '架空 次郎' and user_id is null), 1, '会員が分からない古い記録は id が空のまま出す');
select ok((select bool_and(last_error not like '%@%') from list_failed_emails()), 'エラー文の中のアドレスは伏せたまま');
select pg_temp.logout();
select ok(pg_get_function_result('public.list_failed_emails()'::regprocedure) not like '%address%', '宛先のアドレスの列は返さない');
select ok(pg_get_function_result('public.list_failed_emails()'::regprocedure) like '%user_id uuid%', '会員の id の列を返す');

select pg_temp.login('m1');
select throws_ok($$select * from list_failed_emails()$$, '42501', null, '一般会員は見られない');
select pg_temp.login('t1', 'aal1');
select throws_ok($$select * from list_failed_emails()$$, '42501', null, 'aal1 の会計担当者は見られない');
select pg_temp.logout();
set local role anon;
select throws_ok($$select * from list_failed_emails()$$, '42501', null, '未ログインでは呼べない');
reset role;

select * from finish();
rollback;
