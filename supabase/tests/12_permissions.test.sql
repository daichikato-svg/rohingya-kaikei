-- 権限の総点検。public・private のすべての関数とテーブルを pg_catalog から列挙して確かめる。
-- 新しい関数を足したら、このテストが「確認を忘れていないか」を見る。落ちたら、関数に権限の確認を書くか、
-- 理由を付けて下の例外リストに足す。
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

create temp table fn on commit drop as
select p.oid, p.oid::regprocedure::text as sig, n.nspname as schema, p.proname as name, p.prosecdef as definer,
       p.proconfig, p.prosrc, p.proargnames,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       has_function_privilege('service_role', p.oid, 'execute') as service_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private') and p.prokind = 'f'
  -- 拡張機能（pgtap など）が public に作った関数は対象外
  and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');

-- 権限の確認を本文に持たなくても、ログイン中の会員が呼んでよい関数。理由を必ず書く
create temp table auth_exceptions (name text primary key, reason text not null) on commit drop;
insert into auth_exceptions values
  ('has_aal2', 'JWT の aal を読むだけの判定そのもの。ほかの関数とポリシーが権限の確認に使う'),
  ('fiscal_year_start', '会計年度の開始日を返すだけ。年度の規則（fiscal_year_rules）は会員が読める設定で、個人の情報を含まない'),
  ('fiscal_year_end', 'fiscal_year_start と同じ'),
  ('fiscal_year_of', 'fiscal_year_start と同じ'),
  ('is_live_collection', 'RLS のポリシー（collection_members）の中で使う判定。ID を知っていても「削除されていないか」しか分からない'),
  ('is_submitted_expense', 'RLS のポリシー（経費の履歴・領収書・Storage）の中で使う判定。ID を知っていても「提出済みか」しか分からない');

-- サーバー（service_role）だけが呼ぶ関数。会員が呼べると、他人になりすました記録や、メールの送信記録の書き換えができてしまう
create temp table service_only (sig text primary key) on commit drop;
insert into service_only values
  ('request_notify_email_change(uuid,text,text)'), ('confirm_notify_email_change(text)'),
  ('can_add_receipt(uuid,uuid)'), ('register_receipt(uuid,uuid,text,text,integer,text)'),
  ('can_attach_proof(uuid,uuid)'), ('register_proof(uuid,uuid,text)'), ('register_manual_receipt(uuid,uuid,text)'),
  ('is_registered_file(text,text)'), ('claim_emails(integer)'), ('finish_email(uuid,text,text)'),
  ('note_upload_request(uuid)'), ('purge_old_emails()'), ('purge_old_notifications()'),
  ('log_mfa_change(uuid,uuid,text)'), ('mark_images_backed_up(text[])'),
  ('record_app_error(text,text,text,text,text)'), ('purge_old_app_errors()');

-- (a) security definer の関数は search_path を固定している（呼び出し側のスキーマにすり替えられないように）
select is(
  array(select sig from fn where definer and not coalesce(proconfig, '{}') && array['search_path=', 'search_path=""'] order by 1),
  '{}'::text[], 'security definer の関数はすべて search_path を空に固定している');
select is(
  array(select sig from fn where not definer and not coalesce(proconfig, '{}') && array['search_path=', 'search_path=""'] order by 1),
  '{}'::text[], 'security definer でない関数も search_path を空に固定している');

-- (b) 未ログイン（anon）は public・private のどの関数も呼べない
select is(array(select sig from fn where anon_exec order by 1), '{}'::text[], '未ログインはどの関数も実行できない');
select is(has_schema_privilege('anon', 'private', 'usage') or has_schema_privilege('authenticated', 'private', 'usage'), false,
  '未ログインと会員は private スキーマを使えない');
select is(array(select sig from fn where schema = 'private' and (auth_exec or anon_exec) order by 1), '{}'::text[],
  'private の関数には実行の権限も付いていない');

-- (c) 会員（authenticated）が呼べる関数は、本文で権限を確かめている。または例外リストにある。
-- 権限を確かめる private の関数（private.assert_report_args など、本文で require_* を呼ぶもの）を通しても良い
create temp table guard (re text) on commit drop;
insert into guard values ('(private\.require_(member|treasurer|admin)\(|auth\.uid\(\)|public\.is_(admin|treasurer|active_member)\(|public\.has_aal2\(|public\.can_treasury\()');
update guard set re = re || '|private\.(' || (select string_agg(name, '|') from fn where schema = 'private' and prosrc ~ (select re from guard)) || ')\(';
select is(
  array(select sig from fn
        where schema = 'public' and auth_exec
          and prosrc !~ (select re from guard)
          and name not in (select name from auth_exceptions)
        order by 1),
  '{}'::text[], '会員が呼べる関数は、本文で権限（require_*・auth.uid()・is_admin・has_aal2 など）を確かめている');
select is(array(select name from auth_exceptions where name not in (select name from fn where schema = 'public' and auth_exec) order by 1), '{}'::text[],
  '例外リストに、もう会員が呼べない（なくなった）関数が残っていない');
-- 「実行する会員」を引数で受け取る関数は、呼び出し側（サーバー）を信用している。会員が直接呼べてはいけない
select is(array(select sig from fn where schema = 'public' and auth_exec and 'p_actor' = any (coalesce(proargnames, '{}')) order by 1), '{}'::text[],
  '実行者（p_actor）を引数で受け取る関数は、会員が呼べない');

-- (d) サーバーだけの関数は、会員に付いていない。サーバーからは呼べる
select is(array(select sig from fn where schema = 'public' and sig in (select sig from service_only) and auth_exec order by 1), '{}'::text[],
  'サーバー（service_role）だけの関数は、会員に付いていない');
select is(array(select s.sig from service_only s where not exists (select 1 from fn where fn.sig = s.sig and fn.service_exec) order by 1), '{}'::text[],
  'サーバーだけの関数は service_role から呼べる（リストの関数名が古くなっていない）');
-- 会員にもサーバーにも付いていない public の関数は、Auth のフックだけ
select is(array(select sig from fn where schema = 'public' and not auth_exec and sig not in (select sig from service_only) order by 1),
  array['hook_before_user_created(jsonb)'], '会員が呼べない public の関数は、サーバー用のリストかフックのどちらか（分類を忘れていない）');

-- テーブル -------------------------------------------------------------------
select is(array(select c.relname::text from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1),
  '{}'::text[], 'public のすべてのテーブルで RLS が有効');
-- 書き込みは関数だけ。会員と未ログインには、どのテーブルにも SELECT 以外の権限がない
select is(array(select distinct grantee || ':' || table_name || ':' || privilege_type from information_schema.role_table_grants
                where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC') and privilege_type <> 'SELECT'
                   or table_schema = 'public' and grantee in ('anon', 'PUBLIC') order by 1),
  '{}'::text[], '未ログインはどのテーブルも読めず、会員はどのテーブルにも直接書き込めない');

select * from finish();
rollback;
