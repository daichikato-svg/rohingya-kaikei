-- 回数の上限の追加（#25・#26）と、会計担当者による通知先メールの変更での形式チェック（#27）。
-- Supabase Auth の回数制限は IP ごとで、本番ではすべて Vercel のサーバーから届くため、会員ごとの上限を DB で持つ。

-- 認証コードの確認：会員ごとに15分で10回まで。ログイン中の本人が、確認の前に呼ぶ
create function public.note_mfa_attempt() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member();
begin
  perform private.enforce_rate_limit(v_uid, 'mfa.verify', 10, '15 minutes');
end $$;

-- アップロード用URLの発行：会員ごとに1時間で30回まで。サーバーが権限を確かめたあとに呼ぶ
create function public.note_upload_request(p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_actor is null then perform private.fail('利用できる会員ではありません'); end if;
  perform private.enforce_rate_limit(p_actor, 'upload', 30);
end $$;

-- メールアドレスの形式（本人の変更 request_notify_email_change と同じ規則）
create function private.assert_email(p_email text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_email is null or length(p_email) > 254 or p_email !~ '^[^@[:space:],;<>]+@[^@[:space:],;<>]+\.[^@[:space:],;<>]+$' then
    perform private.fail('メールアドレスの形式が正しくありません');
  end if;
end $$;

-- 空欄（null・空文字）は「ログイン用アドレスに戻す」として通し、それ以外は形式を確かめる
create or replace function private.apply_notify_email(p_actor uuid, p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_new text := nullif(lower(btrim(p_email)), '');
begin
  if v_new is not null then perform private.assert_email(v_new); end if;
  select coalesce(notify_email, login_email) into v_old from public.profiles where id = p_user for update;
  if v_old is null then perform private.fail('会員が見つかりません'); end if;
  -- 変更前のアドレスに知らせる
  perform private.enqueue_mail(p_user, 'notify_email_changed', '通知先メールが変更されました',
    '通知を受け取るメールアドレスが変更されました。心当たりがない場合は会計担当者に連絡してください。', '/mypage');
  update public.profiles set notify_email = v_new, updated_at = now() where id = p_user;
  perform private.write_audit_log(p_actor, 'member.notify_email', 'profiles', p_user::text,
    jsonb_build_object('email', v_old), jsonb_build_object('email', v_new));
end $$;

revoke execute on function public.note_mfa_attempt(), public.note_upload_request(uuid) from public, anon, authenticated;
revoke execute on function private.assert_email(text) from public;
grant execute on function public.note_mfa_attempt() to authenticated;
grant execute on function public.note_upload_request(uuid) to service_role;
