-- dev・ローカル用の架空データ（本番では実行しない）。パスワードはローカルの自動テスト専用
-- 架空会員は Email（パスワード）で作るので、手元だけ Google 以外の登録を許す（private.handle_new_user）。クラウドには入れない
insert into private.dev_flags (name) values ('allow_password_signup') on conflict do nothing;
do $$
declare
  u record;
begin
  for u in select * from (values
    ('00000000-0000-4000-8000-000000000001'::uuid, 'test-member1@keio.jp', '架空 花子', 'member'),
    ('00000000-0000-4000-8000-000000000002'::uuid, 'test-member2@keio.jp', '架空 太郎', 'member'),
    ('00000000-0000-4000-8000-000000000003'::uuid, 'test-treasurer@keio.jp', '会計 一郎', 'treasurer'),
    ('00000000-0000-4000-8000-000000000004'::uuid, 'test-admin@keio.jp', '管理 桜', 'admin')) v(id, email, name, role)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt('local-test-only', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name', u.name), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), u.id, u.id::text, 'email', jsonb_build_object('sub', u.id::text, 'email', u.email), now(), now(), now());
    update public.user_roles set role = u.role::public.app_role where user_id = u.id;
  end loop;
end $$;
