-- 権限判定・監査ログ・通知などの共通関数と、登録時の処理

create function public.is_active_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'active')
$$;

create function public.has_aal2() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;

create function public.is_treasurer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = (select auth.uid()) and p.status = 'active' and r.role in ('treasurer', 'admin'))
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = (select auth.uid()) and p.status = 'active' and r.role = 'admin')
$$;

-- 利用者に見せてよいエラー（アプリは errcode P0001 の文だけを画面に出す）
create function private.fail(p_message text) returns void language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_message using errcode = 'P0001';
end $$;

create function private.require_member() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active_member() then
    raise exception '利用できる会員ではありません' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function private.require_treasurer() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_treasurer() then
    raise exception '会計担当者の権限が必要です' using errcode = '42501';
  end if;
  if not public.has_aal2() then
    raise exception '二段階認証（TOTP）が必要です' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function private.require_admin() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '管理者の権限が必要です' using errcode = '42501';
  end if;
  if not public.has_aal2() then
    raise exception '二段階認証（TOTP）が必要です' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function private.today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Tokyo')::date
$$;

create function private.clean(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(p), '')
$$;

create function private.require_reason(p text) returns text language plpgsql set search_path = '' as $$
begin
  if private.clean(p) is null then perform private.fail('理由を入力してください'); end if;
  return private.clean(p);
end $$;

create function private.write_audit_log(
  p_actor uuid, p_action text, p_table text, p_target text, p_before jsonb default null, p_after jsonb default null
) returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_id, action, target_table, target_id, before, after)
  values (p_actor, p_action, p_table, p_target, p_before, p_after)
$$;

create function private.enforce_rate_limit(p_user uuid, p_action text, p_max integer, p_window interval default '1 hour')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || p_action, 0));
  delete from private.rate_limit_events where user_id = p_user and action = p_action and created_at < now() - p_window;
  if (select count(*) from private.rate_limit_events where user_id = p_user and action = p_action) >= p_max then
    perform private.fail('操作の回数が多すぎます。しばらく待ってからやり直してください');
  end if;
  insert into private.rate_limit_events (user_id, action) values (p_user, p_action);
end $$;

-- 通知とメール。状態変更と同じトランザクションで積み、メールの送信はアプリ側が行う
create function private.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_mail boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, type, title, body, link) values (p_user, p_type, p_title, p_body, p_link);
  if p_mail then perform private.enqueue_mail(p_user, p_type, p_title, p_body, p_link); end if;
end $$;

create function private.enqueue_mail(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.email_outbox (to_address, template, payload)
  select coalesce(notify_email, login_email), p_type,
         jsonb_build_object('name', full_name, 'title', p_title, 'body', p_body, 'link', p_link)
  from public.profiles where id = p_user
$$;

create function private.notify_treasurers(p_except uuid, p_type text, p_title text, p_body text, p_link text, p_mail boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  for v in select p.id from public.profiles p join public.user_roles r on r.user_id = p.id
           where p.status = 'active' and r.role in ('treasurer', 'admin') and p.id is distinct from p_except
  loop perform private.notify(v, p_type, p_title, p_body, p_link, p_mail); end loop;
end $$;

-- 登録 ---------------------------------------------------------------------
create function private.is_keio_email(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(lower(p) ~ '^[^@[:space:]]+@keio\.jp$', false)
$$;

-- Supabase Auth の Before User Created フック。Google 以外・@keio.jp 以外・未確認のメールを拒否する
create function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare v_user jsonb := event -> 'user';
begin
  if not coalesce(lower(v_user ->> 'email') ~ '^[^@[:space:]]+@keio\.jp$', false) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'keio.jp のアカウントでログインしてください'));
  end if;
  if coalesce(v_user -> 'app_metadata' ->> 'provider', '') <> 'google'
     or coalesce(v_user -> 'user_metadata' ->> 'email_verified', 'true') <> 'true' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', '確認済みの Google アカウントが必要です'));
  end if;
  return '{}'::jsonb;
end $$;

create function private.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- フックの登録を忘れても、ここで必ず止まる
  if not private.is_keio_email(new.email) then
    raise exception 'keio.jp 以外のアカウントは登録できません';
  end if;
  insert into public.profiles (id, full_name, login_email)
  values (new.id,
          left(coalesce(private.clean(new.raw_user_meta_data ->> 'full_name'), private.clean(new.raw_user_meta_data ->> 'name'),
                        split_part(new.email, '@', 1)), 100),
          lower(new.email));
  insert into public.user_roles (user_id) values (new.id);
  perform private.write_audit_log(new.id, 'member.register', 'profiles', new.id::text);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

-- ログイン用アドレスの変更を profiles に反映する（変更は管理者の操作だけで行う）
create function private.handle_user_email_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_approver uuid;
begin
  if not private.is_keio_email(new.email) then
    raise exception 'keio.jp 以外のアドレスには変更できません';
  end if;
  select approved_by into v_approver from private.login_email_approvals
    where user_id = new.id and new_email = lower(new.email) and created_at > now() - interval '10 minutes';
  if not found then
    raise exception 'ログイン用アドレスは管理者だけが変更できます';
  end if;
  delete from private.login_email_approvals where user_id = new.id;
  -- 古い Google アカウントとの紐付けを外す。残すと、変更前のアドレスでもこの会員としてログインできてしまう。
  -- 新しいアドレスで最初にログインしたときに、Supabase が同じメールの会員へ紐付け直す
  delete from auth.identities where user_id = new.id and provider = 'google';
  update public.profiles set login_email = lower(new.email), updated_at = now() where id = new.id;
  -- 実際に変わったときに記録する（承認だけで Auth の変更が失敗したときに、変わったと残さないため）
  perform private.write_audit_log(v_approver, 'member.login_email', 'profiles', new.id::text,
    jsonb_build_object('email', lower(old.email)), jsonb_build_object('email', lower(new.email)));
  return new;
end $$;
create table private.login_email_approvals (
  user_id uuid primary key references public.profiles (id),
  new_email text not null,
  approved_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function private.handle_user_email_change();

-- 最初の管理者を決める（SQL Editor から1回だけ実行する。管理者がいる間は使えない）
create function private.bootstrap_admin(p_email text) returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id where r.role = 'admin' and p.status = 'active') then
    raise exception 'すでに管理者がいます。画面から変更してください';
  end if;
  select id into v_id from public.profiles where login_email = lower(p_email) and status = 'active';
  if v_id is null then raise exception '会員が見つかりません。先に一度ログインしてください'; end if;
  update public.user_roles set role = 'admin', granted_at = now() where user_id = v_id;
  perform private.write_audit_log(null, 'role.bootstrap_admin', 'user_roles', v_id::text, null, '{"role":"admin"}');
end $$;

create function public.log_login() returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member();
begin
  perform private.enforce_rate_limit(v_uid, 'login', 30);
  perform private.write_audit_log(v_uid, 'auth.login', 'profiles', v_uid::text);
end $$;
