-- 各テストの先頭で \ir する。架空の会員と、ログイン状態を切り替える関数
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
create function pg_temp.login(p_who text, p_aal text default 'aal1') returns void language plpgsql as $$
declare v uuid := pg_temp.uid(p_who);
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', p_aal)::text, true);
end $$;
create function pg_temp.logout() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.uid(p_who text) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-00000000000' || case p_who when 'm1' then '1' when 'm2' then '2' when 't1' then '3' when 't2' then '4' when 'ad' then '5' end)::uuid
$$;
create function pg_temp.cat(p_kind text, p_name text) returns uuid language sql as $$ select id from public.categories where kind = p_kind::public.category_kind and name = p_name $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Tokyo')::date $$;
-- seed のデータに影響されないように、既存の権限は一般会員に落とす（ROLLBACK で元に戻る）
update public.user_roles set role = 'member';
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.uid(w), 'authenticated', 'authenticated', 'pgtap-' || w || '@keio.jp', now(), jsonb_build_object('full_name', 'テスト ' || w)
from unnest(array['m1', 'm2', 't1', 't2', 'ad']) w;
update public.user_roles set role = 'treasurer' where user_id in (pg_temp.uid('t1'), pg_temp.uid('t2'));
update public.user_roles set role = 'admin' where user_id = pg_temp.uid('ad');
create temp table ctx (k text primary key, v uuid); grant all on ctx to public;
