-- 想定外のエラーの記録（2026-12-21 決定。docs/db-design.md「想定外のエラーの記録」）
begin;
\ir _helpers.inc
select no_plan();
-- seed などの既存の記録に影響されないように、空にしてから始める（ROLLBACK で元に戻る）
delete from app_errors;
delete from private.app_error_alerts;
create function pg_temp.alerts() returns integer language sql as $$
  select count(*)::int from notifications where type = 'app_errors' and user_id = pg_temp.uid('ad') $$;

-- 権限 -------------------------------------------------------------------------
select pg_temp.login('m1');
select throws_ok($$select record_app_error('x', 'Error')$$, '42501', null, '会員は記録の関数を呼べない');
select throws_ok($$select * from list_app_errors()$$, '42501', null, '一般会員は一覧を見られない');
select throws_ok($$select ack_app_errors()$$, '42501', null, '一般会員は確認済みにできない');
select throws_ok($$select purge_old_app_errors()$$, '42501', null, '会員は削除の関数を呼べない');
select throws_ok($$select * from app_errors$$, '42501', null, 'テーブルは直接読めない');
select pg_temp.login('t1', 'aal2');
select throws_ok($$select * from list_app_errors()$$, '42501', null, '会計担当者は一覧を見られない');
select pg_temp.login('ad', 'aal1');
select throws_ok($$select * from list_app_errors()$$, '42501', null, 'aal1 の管理者は一覧を見られない');
select throws_ok($$select ack_app_errors()$$, '42501', null, 'aal1 の管理者は確認済みにできない');
select pg_temp.login('ad', 'aal2');
select throws_ok($$select record_app_error('x', 'Error')$$, '42501', null, '管理者もブラウザからは記録できない（サーバーだけ）');
select throws_ok($$select * from app_errors$$, '42501', null, '管理者もテーブルは直接読めない');
select throws_ok($$insert into app_errors (source, error_name) values ('x', 'Error')$$, '42501', null, '管理者もテーブルに直接書けない');
select pg_temp.logout();
set local role anon;
select throws_ok($$select * from list_app_errors()$$, '42501', null, '未ログインでは呼べない');
select throws_ok($$select record_app_error('x', 'Error')$$, '42501', null, '未ログインでは記録できない');
reset role;
select ok(has_function_privilege('service_role', 'public.record_app_error(text, text, text, text, text)', 'execute'), 'サーバー（service_role）は記録できる');
select ok(has_function_privilege('service_role', 'public.purge_old_app_errors()', 'execute'), 'サーバー（service_role）は古い記録を消せる');
select ok((select relrowsecurity from pg_class where oid = 'public.app_errors'::regclass), 'RLS が有効');

-- upsert：同じ「処理名＋種類＋コード＋パス」は1行にまとめる -------------------------------------
select record_app_error('action', 'TypeError', 'ECONNRESET');
select record_app_error('action', 'TypeError', 'ECONNRESET');
select record_app_error('action', 'TypeError', 'ECONNRESET');
select record_app_error('action', 'TypeError');
select record_app_error('request.render', 'Error', null, '/treasury/members/[id]?q=x', 'd1');
select record_app_error('request.render', 'Error', null, '/treasury/members/[id]', 'd2');
select record_app_error('request.render', 'Error', null, '/treasury/members/[id]', 'd1');
select is((select count(*)::int from app_errors), 3, '同じものは1行にまとめ、コードやパスが違えば別の行にする');
select is((select count from app_errors where source = 'action' and code = 'ECONNRESET'), 3, '件数を増やす');
select is((select new_count from app_errors where source = 'action' and code = 'ECONNRESET'), 3, '確認していない件数も増やす');
select is((select path from app_errors where source = 'request.render'), '/treasury/members/[id]', 'パスのクエリは残さない');
select is((select digests from app_errors where source = 'request.render'), array['d2', 'd1'], 'エラー番号は重ねずに新しい順に残す');
select ok((select last_seen_at >= first_seen_at from app_errors where source = 'action' and code = 'ECONNRESET'), '最初と最後の発生日時を残す');
select record_app_error('request.render', 'Error', null, '/treasury/members/[id]', 'd' || i) from generate_series(3, 9) i;
select is((select digests from app_errors where source = 'request.render'), array['d9', 'd8', 'd7', 'd6', 'd5'], 'エラー番号は5つまで');

-- 形の合わない値は、例外を出さずに記録しない
select lives_ok($$select record_app_error('x', 'bad name a@keio.jp')$$, '形の合わない種類でも例外を出さない');
select lives_ok($$select record_app_error(null, 'Error')$$, '処理名がなくても例外を出さない');
select lives_ok($$select record_app_error('x', 'Error', 'code with space')$$, '形の合わないコードでも例外を出さない');
select lives_ok($$select record_app_error('x', 'Error', null, '/a b')$$, '形の合わないパスでも例外を出さない');
select lives_ok($$select record_app_error('x', 'Error', null, '/files/a@keio.jp')$$, 'メールアドレスの入ったパスでも例外を出さない');
select is((select count(*)::int from app_errors where source in ('x') or source is null), 0, '形の合わない値は記録しない');
select record_app_error('x2', 'Error', null, null, 'a@keio.jp');
select is((select digests from app_errors where source = 'x2'), '{}'::text[], 'メールアドレスのような番号は残さない');

-- 一覧と確認済み ---------------------------------------------------------------------
-- 同じトランザクションの中では now() が同じなので、ほかの行を少し前に起きたことにする
update app_errors set last_seen_at = now() - interval '1 minute' where source <> 'x2';
select pg_temp.login('ad', 'aal2');
select is((select source from list_app_errors() limit 1), 'x2', '一覧は最後の発生の新しい順');
select is((select count(*)::int from list_app_errors()), 4, '管理者は一覧を見られる');
create temp table logs_before as select count(*) as n from audit_logs where action = 'app_errors.ack';
select is(ack_app_errors(array[(select id from list_app_errors() where source = 'x2')]), 1, '1行だけ確認済みにできる');
select is((select count(*)::int from list_app_errors() where new_count > 0), 3, 'ほかの行は確認していないまま');
select is(ack_app_errors(), 3, 'まとめて確認済みにできる');
select is(ack_app_errors(), 0, '確認するものがなければ0');
select is((select count(*)::int from list_app_errors() where acknowledged_at is null or new_count > 0), 0, 'すべて確認済み');
select is((select count from list_app_errors() where code = 'ECONNRESET'), 3, '確認済みにしても合計の件数は残す');
select is((select count(*)::int from audit_logs where action = 'app_errors.ack') - (select n::int from logs_before), 2, '確認済みにした操作を操作履歴に残す（0件のときは残さない）');
select is((select after ->> 'count' from audit_logs where action = 'app_errors.ack' order by id desc limit 1), '3', '操作履歴には件数を残す');
select pg_temp.logout();
select record_app_error('action', 'TypeError', 'ECONNRESET');
select is((select new_count from app_errors where code = 'ECONNRESET'), 1, 'また起きると「確認していない」に戻る');

-- 通知：確認していないエラーが24時間で10件以上になったら、その日に1回だけ管理者に知らせる -----------------
-- 上の確認で10件を超えて知らせているので、知らせた記録を消してから確かめる
delete from private.app_error_alerts;
delete from notifications where type = 'app_errors';
select is(pg_temp.alerts(), 0, '10件未満では知らせない');
select record_app_error('action', 'Error', 'n' || i) from generate_series(1, 8) i;
select is(pg_temp.alerts(), 0, '9件ではまだ知らせない');
select record_app_error('action', 'Error', 'n9');
select is(pg_temp.alerts(), 1, '10件になったら管理者に知らせる');
select is((select link from notifications where type = 'app_errors' and user_id = pg_temp.uid('ad')), '/treasury/settings/errors', '通知からエラーの記録の画面へ移れる');
select is((select count(*)::int from notifications where type = 'app_errors' and user_id <> pg_temp.uid('ad')), 0, '管理者以外には知らせない');
select is((select count(*)::int from email_outbox where template = 'app_errors'), 0, 'メールは送らない');
select record_app_error('action', 'Error', 'n' || i) from generate_series(10, 30) i;
select is(pg_temp.alerts(), 1, '同じ日には2回知らせない');
-- 確認していない件数は、24時間以内に起きた行だけで数える
delete from private.app_error_alerts;
update app_errors set last_seen_at = now() - interval '25 hours';
select record_app_error('action', 'Error', 'fresh');
select is(pg_temp.alerts(), 1, '24時間より前のエラーは数えない');

-- 90日での削除 ---------------------------------------------------------------------
update app_errors set last_seen_at = now() - interval '90 days' - interval '1 second' where code = 'n1';
update app_errors set last_seen_at = now() - interval '89 days' where code = 'n2';
insert into private.app_error_alerts (day) values (private.today() - 91);
select is(purge_old_app_errors(), 1, '最後に起きてから90日を過ぎた行を消す');
select is((select count(*)::int from app_errors where code in ('n1', 'n2')), 1, '90日以内の行は残す');
select is((select count(*)::int from private.app_error_alerts where day < private.today() - 90), 0, '古い通知の記録も消す');
select is(purge_old_app_errors(), 0, '2回目は何も消さない');

-- 列に本文を入れる場所がない --------------------------------------------------------------
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'app_errors'
  and column_name in ('message', 'stack', 'body', 'email', 'input')), 0, 'メッセージ本文・スタック・入力の列はない');

select * from finish();
rollback;
