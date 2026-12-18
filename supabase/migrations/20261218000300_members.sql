-- プロフィール・口座・会員管理・設定の関数

create function public.update_my_profile(p_full_name text, p_grade text, p_cohort text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member();
begin
  if private.clean(p_full_name) is null then perform private.fail('氏名を入力してください'); end if;
  update public.profiles set full_name = private.clean(p_full_name), grade = private.clean(p_grade),
         cohort = private.clean(p_cohort), updated_at = now() where id = v_uid;
end $$;

create function public.save_my_bank_account(p_ciphertext text, p_key_version smallint, p_last4 text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member(); v_exists boolean;
begin
  perform private.enforce_rate_limit(v_uid, 'bank.save', 10);
  select exists (select 1 from public.bank_accounts where user_id = v_uid) into v_exists;
  insert into public.bank_accounts (user_id, ciphertext, key_version, account_last4)
  values (v_uid, p_ciphertext, p_key_version, p_last4)
  on conflict (user_id) do update set ciphertext = excluded.ciphertext, key_version = excluded.key_version,
    account_last4 = excluded.account_last4, updated_at = now();
  -- 口座番号は（末尾4桁も）記録しない
  perform private.write_audit_log(v_uid, case when v_exists then 'bank.update' else 'bank.create' end, 'bank_accounts', v_uid::text);
end $$;

-- 暗号文を取り出す唯一の入口。取り出しは必ず操作履歴に残る
create function public.reveal_bank_account(p_user uuid) returns table (ciphertext text, key_version smallint)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member();
begin
  if p_user <> v_uid then perform private.require_treasurer(); end if;
  perform private.enforce_rate_limit(v_uid, 'bank.reveal', 100);
  return query select b.ciphertext, b.key_version from public.bank_accounts b where b.user_id = p_user;
  if found then
    perform private.write_audit_log(v_uid, 'bank.reveal', 'bank_accounts', p_user::text);
  end if;
end $$;

-- 通知先メール ---------------------------------------------------------------
-- サーバー（secret key）だけが呼ぶ。会員が自分で決めたトークンを登録して、メールを受け取らずに確認できないようにするため
create function public.request_notify_email_change(p_actor uuid, p_email text, p_token_hash text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  if not exists (select 1 from public.profiles where id = p_actor and status = 'active') then
    raise exception '利用できる会員ではありません' using errcode = '42501';
  end if;
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:],;<>]+@[^@[:space:],;<>]+\.[^@[:space:],;<>]+$' then
    perform private.fail('メールアドレスの形式が正しくありません');
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then perform private.fail('確認用の値が正しくありません'); end if;
  perform private.enforce_rate_limit(p_actor, 'notify_email', 5);
  delete from public.notify_email_changes where user_id = p_actor and confirmed_at is null;
  insert into public.notify_email_changes (user_id, new_email, token_hash, expires_at)
  values (p_actor, v_email, p_token_hash, now() + interval '24 hours');
end $$;

create function private.apply_notify_email(p_actor uuid, p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  select coalesce(notify_email, login_email) into v_old from public.profiles where id = p_user for update;
  if v_old is null then perform private.fail('会員が見つかりません'); end if;
  -- 変更前のアドレスに知らせる
  perform private.enqueue_mail(p_user, 'notify_email_changed', '通知先メールが変更されました',
    '通知を受け取るメールアドレスが変更されました。心当たりがない場合は会計担当者に連絡してください。', '/mypage');
  update public.profiles set notify_email = nullif(lower(btrim(p_email)), ''), updated_at = now() where id = p_user;
  perform private.write_audit_log(p_actor, 'member.notify_email', 'profiles', p_user::text,
    jsonb_build_object('email', v_old), jsonb_build_object('email', nullif(lower(btrim(p_email)), '')));
end $$;

-- 確認リンク（ログインしていない端末でも開けるように、サーバーの service_role からだけ呼ぶ）
create function public.confirm_notify_email_change(p_token_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.notify_email_changes;
begin
  update public.notify_email_changes c set confirmed_at = now()
  from public.profiles p
  where c.token_hash = p_token_hash and c.confirmed_at is null and c.expires_at > now() and p.id = c.user_id and p.status = 'active'
  returning c.* into v;
  if v.id is null then return false; end if;
  perform private.apply_notify_email(v.user_id, v.user_id, v.new_email);
  return true;
end $$;

create function public.reset_my_notify_email() returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member();
begin perform private.apply_notify_email(v_uid, v_uid, null); end $$;

create function public.set_member_notify_email(p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer();
begin perform private.apply_notify_email(v_uid, p_user, p_email); end $$;

-- 権限と状態 -----------------------------------------------------------------
create function private.assert_not_last_admin(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_roles where user_id = p_user and role = 'admin')
     and not exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
                     where r.role = 'admin' and p.status = 'active' and p.id <> p_user) then
    perform private.fail('最後の管理者は変更できません。先に別の管理者を指定してください');
  end if;
end $$;

create function public.set_member_role(p_user uuid, p_role public.app_role) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_old public.app_role; v_name text; v_label text; v_admin uuid;
begin
  perform pg_advisory_xact_lock(hashtext('member_admin'));
  v_uid := private.require_admin();
  select r.role, p.full_name into v_old, v_name from public.user_roles r join public.profiles p on p.id = r.user_id
    where r.user_id = p_user and p.status = 'active' for update of r;
  if v_old is null then perform private.fail('利用中の会員が見つかりません'); end if;
  if v_old = p_role then return; end if;
  if v_old = 'admin' then perform private.assert_not_last_admin(p_user); end if;
  update public.user_roles set role = p_role, granted_by = v_uid, granted_at = now() where user_id = p_user;
  perform private.write_audit_log(v_uid, 'role.change', 'user_roles', p_user::text,
    jsonb_build_object('role', v_old), jsonb_build_object('role', p_role));
  v_label := case p_role when 'admin' then '管理者' when 'treasurer' then '会計担当者' else '一般会員' end;
  perform private.notify(p_user, 'role_changed', '権限が変更されました', 'あなたの権限が「' || v_label || '」になりました。', '/mypage', true);
  for v_admin in select r.user_id from public.user_roles r join public.profiles p on p.id = r.user_id
                 where r.role = 'admin' and p.status = 'active' and r.user_id <> p_user loop
    perform private.notify(v_admin, 'role_changed', '会員の権限が変更されました', v_name || 'さんの権限が「' || v_label || '」になりました。', '/treasury/members/' || p_user, true);
  end loop;
end $$;

create function public.set_member_status(p_user uuid, p_status public.member_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_old public.member_status; v_role public.app_role;
begin
  perform pg_advisory_xact_lock(hashtext('member_admin'));
  v_uid := private.require_treasurer();
  select p.status, r.role into v_old, v_role from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = p_user for update of p;
  if v_old is null then perform private.fail('会員が見つかりません'); end if;
  if v_role <> 'member' and not public.is_admin() then
    perform private.fail('会計担当者と管理者の状態を変えられるのは管理者だけです');
  end if;
  if v_old = p_status then return; end if;
  if v_old = 'withdrawn' then perform private.fail('退会した会員の状態は変更できません'); end if;
  if p_status <> 'active' then perform private.assert_not_last_admin(p_user); end if;
  if p_status = 'withdrawn' then
    if exists (select 1 from public.expense_requests where applicant_id = p_user and status = 'approved') then
      perform private.fail('振込待ちの経費があるため退会処理できません');
    end if;
    delete from public.bank_accounts where user_id = p_user;
    update public.user_roles set role = 'member', granted_by = v_uid, granted_at = now() where user_id = p_user and role <> 'member';
  end if;
  update public.profiles set status = p_status, updated_at = now() where id = p_user;
  perform private.write_audit_log(v_uid, case p_status when 'active' then 'member.resume' when 'suspended' then 'member.suspend' else 'member.withdraw' end,
    'profiles', p_user::text, jsonb_build_object('status', v_old, 'role', v_role), jsonb_build_object('status', p_status));
  if p_status in ('active', 'suspended') then
    perform private.enqueue_mail(p_user, 'status_changed',
      case p_status when 'active' then 'アカウントの利用が再開されました' else 'アカウントの利用が停止されました' end,
      case p_status when 'active' then '再びログインして利用できます。' else '利用を停止しました。詳しくは会計担当者に連絡してください。' end,
      -- 停止中はアプリを開いても使えないので、リンクを載せない
      case p_status when 'active' then '/' end);
  end if;
end $$;

-- 管理者が承認し、その後サーバーが Auth の管理APIでアドレスを書き換える
create function public.approve_login_email_change(p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin(); v_new text := lower(btrim(p_email)); v_old text;
begin
  if not private.is_keio_email(v_new) then perform private.fail('@keio.jp のアドレスを入力してください'); end if;
  select login_email into v_old from public.profiles where id = p_user;
  if v_old is null then perform private.fail('会員が見つかりません'); end if;
  if exists (select 1 from public.profiles where login_email = v_new) then perform private.fail('このアドレスはすでに登録されています'); end if;
  -- 操作履歴は、Auth のアドレスが実際に変わったときにトリガーが書く
  insert into private.login_email_approvals (user_id, new_email, approved_by) values (p_user, v_new, v_uid)
    on conflict (user_id) do update set new_email = excluded.new_email, approved_by = excluded.approved_by, created_at = now();
end $$;

-- 設定 -----------------------------------------------------------------------
create function public.fiscal_year_start(p_year integer) returns date language sql stable security definer set search_path = '' as $$
  select make_date(p_year, (select start_month from public.fiscal_year_rules where effective_from_year <= p_year order by effective_from_year desc limit 1), 1)
$$;
create function public.fiscal_year_end(p_year integer) returns date language sql stable security definer set search_path = '' as $$
  select public.fiscal_year_start(p_year + 1) - 1
$$;
create function public.fiscal_year_of(p_date date) returns integer language sql stable security definer set search_path = '' as $$
  select max(y) from generate_series(extract(year from p_date)::int - 2, extract(year from p_date)::int) y
  where public.fiscal_year_start(y) <= p_date
$$;

create function public.update_settings(p_allow_self_approval boolean, p_start_month smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin(); v_old boolean; v_cur integer := public.fiscal_year_of(private.today()); v_y integer; v_last smallint;
begin
  select allow_self_approval into v_old from public.app_settings where id = 1 for update;
  if v_old is distinct from p_allow_self_approval then
    update public.app_settings set allow_self_approval = p_allow_self_approval, updated_by = v_uid, updated_at = now() where id = 1;
    perform private.write_audit_log(v_uid, 'settings.self_approval', 'app_settings', '1',
      jsonb_build_object('allow_self_approval', v_old), jsonb_build_object('allow_self_approval', p_allow_self_approval));
  end if;
  select start_month into v_last from public.fiscal_year_rules order by effective_from_year desc limit 1;
  if v_last is distinct from p_start_month then
    delete from public.fiscal_year_rules where effective_from_year > v_cur;
    if (select start_month from public.fiscal_year_rules order by effective_from_year desc limit 1) <> p_start_month then
      -- まだ始まっていない最初の年度から適用する
      v_y := v_cur + 1;
      while make_date(v_y, p_start_month, 1) <= private.today() loop v_y := v_y + 1; end loop;
      insert into public.fiscal_year_rules (effective_from_year, start_month, created_by) values (v_y, p_start_month, v_uid);
    end if;
    perform private.write_audit_log(v_uid, 'settings.fiscal_year', 'fiscal_year_rules', v_y::text,
      jsonb_build_object('start_month', v_last), jsonb_build_object('start_month', p_start_month, 'from_year', v_y));
  end if;
end $$;

create function public.save_category(p_id uuid, p_kind public.category_kind, p_name text, p_requires_project boolean, p_is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin(); v_old public.categories; v_new public.categories;
begin
  if private.clean(p_name) is null then perform private.fail('名前を入力してください'); end if;
  if p_id is null then
    insert into public.categories (kind, name, requires_project, sort_order)
    values (p_kind, private.clean(p_name), p_kind = 'expense_type' and p_requires_project,
            (select coalesce(max(sort_order), 0) + 1 from public.categories where kind = p_kind)) returning * into v_new;
  else
    select * into v_old from public.categories where id = p_id for update;
    if v_old.id is null then perform private.fail('区分が見つかりません'); end if;
    if not p_is_active and v_old.is_active and not exists (select 1 from public.categories where kind = v_old.kind and is_active and id <> p_id) then
      perform private.fail('最後の区分は無効にできません');
    end if;
    update public.categories set name = private.clean(p_name), is_active = p_is_active,
      requires_project = v_old.kind = 'expense_type' and p_requires_project where id = p_id returning * into v_new;
  end if;
  perform private.write_audit_log(v_uid, 'settings.category', 'categories', v_new.id::text,
    case when v_old.id is null then null else to_jsonb(v_old) end, to_jsonb(v_new));
exception when unique_violation then
  perform private.fail('同じ名前の区分がすでにあります');
end $$;

create function private.require_category(p_id uuid, p_kind public.category_kind) returns public.categories
language plpgsql stable security definer set search_path = '' as $$
declare v public.categories;
begin
  select * into v from public.categories where id = p_id and kind = p_kind and is_active;
  if v.id is null then perform private.fail('区分を選び直してください'); end if;
  return v;
end $$;

create function public.set_opening_balance(p_year integer, p_amount integer, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_old public.opening_balances;
begin
  select * into v_old from public.opening_balances where fiscal_year = p_year for update;
  insert into public.opening_balances (fiscal_year, amount, note, set_by) values (p_year, p_amount, private.clean(p_note), v_uid)
  on conflict (fiscal_year) do update set amount = excluded.amount, note = excluded.note, set_by = excluded.set_by, set_at = now();
  perform private.write_audit_log(v_uid, 'ledger.opening_balance', 'opening_balances', p_year::text,
    case when v_old.fiscal_year is null then null else jsonb_build_object('amount', v_old.amount, 'note', v_old.note) end,
    jsonb_build_object('amount', p_amount, 'note', private.clean(p_note)));
end $$;
