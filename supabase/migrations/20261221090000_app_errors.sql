-- 想定外のエラーの記録（docs/db-design.md「想定外のエラーの記録」。2026-12-21 決定）
-- Vercel の無料プランのログは1時間しか残らないので、想定外のエラーを DB に残し、管理者が設定 →「エラーの記録」で見る。
-- 残すのは処理名・種類・コード・画面のパス・エラー番号（digest）・件数・日時だけ。
-- メッセージ本文・スタックトレース・入力・口座番号・トークン・メールアドレスは残さない（lib/log.ts の logUnexpected と同じ方針）。

-- テーブル -------------------------------------------------------------------
-- 同じ「処理名＋種類＋コード＋パス」は1行にまとめて件数を増やす（行が増え続けないように）
create table public.app_errors (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source ~ '^[A-Za-z0-9_. :/-]{1,100}$'),
  error_name text not null check (error_name ~ '^[A-Za-z0-9_.$-]{1,60}$'),
  code text not null default '' check (code ~ '^[A-Za-z0-9_.-]{0,40}$'),
  path text not null default '' check (char_length(path) <= 200 and path !~ '[?#[:space:]]'),
  -- 画面に出したエラー番号と突き合わせるため、新しいものから5つまで残す
  digests text[] not null default '{}' check (cardinality(digests) <= 5),
  count integer not null default 1 check (count >= 1),
  -- 最後に「確認済み」にしてからの件数（通知の判定に使う）
  new_count integer not null default 1 check (new_count >= 0),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.profiles (id) on delete set null,
  unique (source, error_name, code, path)
);
create index on public.app_errors (last_seen_at desc);

-- テーブルは誰にも直接読ませない・書かせない。読むのは下の DB 関数だけ
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;

-- 管理者に知らせた日（日本時間）。同じ日に何度も知らせない
create table private.app_error_alerts (
  day date primary key,
  created_at timestamptz not null default now()
);

-- 記録（サーバーだけ。service_role） -------------------------------------------------
-- 形の合わない値は記録しない（例外を出さずに何もしない。記録の失敗で元の処理を止めないため）
create function public.record_app_error(p_source text, p_name text, p_code text default null, p_path text default null, p_digest text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_code text := coalesce(p_code, '');
  v_path text := coalesce(split_part(split_part(p_path, '?', 1), '#', 1), '');
  v_digest text := case when p_digest ~ '^[A-Za-z0-9_-]{1,64}$' then p_digest end;
  v_unacked bigint;
  v_admin uuid;
begin
  if not coalesce(p_source ~ '^[A-Za-z0-9_. :/-]{1,100}$' and p_name ~ '^[A-Za-z0-9_.$-]{1,60}$' and v_code ~ '^[A-Za-z0-9_.-]{0,40}$'
                  and char_length(v_path) <= 200 and v_path !~ '[[:space:]@%]', false) then
    return;
  end if;
  -- 種類の数が想定を大きく超えたら、新しい種類は足さない（既存の行の件数は増やす）
  if (select count(*) from public.app_errors) >= 1000
     and not exists (select 1 from public.app_errors where source = p_source and error_name = p_name and code = v_code and path = v_path) then
    return;
  end if;
  insert into public.app_errors as e (source, error_name, code, path, digests)
  values (p_source, p_name, v_code, v_path, case when v_digest is null then '{}' else array[v_digest] end)
  on conflict (source, error_name, code, path) do update set
    count = least(e.count::bigint + 1, 2147483647)::integer,
    new_count = least(e.new_count::bigint + 1, 2147483647)::integer,
    last_seen_at = now(),
    digests = case when v_digest is null or v_digest = any (e.digests) then e.digests
                   else (array[v_digest] || e.digests)[1:5] end;

  -- 確認していないエラーが24時間で10件以上になったら、その日に1回だけ管理者にサイト内通知を出す
  select coalesce(sum(new_count), 0) into v_unacked from public.app_errors where last_seen_at > now() - interval '24 hours';
  if v_unacked < 10 then return; end if;
  insert into private.app_error_alerts (day) values (private.today()) on conflict do nothing;
  if not found then return; end if;
  for v_admin in select r.user_id from public.user_roles r join public.profiles p on p.id = r.user_id
                 where r.role = 'admin' and p.status = 'active' loop
    perform private.notify(v_admin, 'app_errors', '想定外のエラーが続いています',
      '確認していないエラーが24時間で10件を超えました。設定の「エラーの記録」で確かめてください。', '/treasury/settings/errors', false);
  end loop;
end $$;

-- 一覧（管理者・aal2）。最後に起きた順に200件まで ----------------------------------------
create function public.list_app_errors()
returns table (id uuid, source text, error_name text, code text, path text, digests text[], count integer, new_count integer,
               first_seen_at timestamptz, last_seen_at timestamptz, acknowledged_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select e.id, e.source, e.error_name, e.code, e.path, e.digests, e.count, e.new_count, e.first_seen_at, e.last_seen_at, e.acknowledged_at
    from public.app_errors e order by e.last_seen_at desc limit 200;
end $$;

-- 確認済みにする（管理者・aal2）。p_ids が null なら、確認していないものをすべて。操作履歴に件数を残す
create function public.ack_app_errors(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin(); v_count integer;
begin
  update public.app_errors set new_count = 0, acknowledged_at = now(), acknowledged_by = v_uid
  where new_count > 0 and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform private.write_audit_log(v_uid, 'app_errors.ack', 'app_errors', null, null, jsonb_build_object('count', v_count));
  end if;
  return v_count;
end $$;

-- 古い記録を消す：最後に起きてから90日たった行。サーバーが送信待ちのメールを送り終えたときに呼ぶ（purge_old_emails と同じ）
create function public.purge_old_app_errors() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from public.app_errors where last_seen_at < now() - interval '90 days';
  get diagnostics v_count = row_count;
  delete from private.app_error_alerts where day < private.today() - 90;
  return v_count;
end $$;

-- 権限 ---------------------------------------------------------------------
revoke execute on function public.record_app_error(text, text, text, text, text), public.list_app_errors(),
  public.ack_app_errors(uuid[]), public.purge_old_app_errors() from public, anon, authenticated;
grant execute on function public.record_app_error(text, text, text, text, text), public.purge_old_app_errors() to service_role;
grant execute on function public.list_app_errors(), public.ack_app_errors(uuid[]) to authenticated;
revoke all on private.app_error_alerts from public;
