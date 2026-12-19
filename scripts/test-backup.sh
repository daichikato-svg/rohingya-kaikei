#!/usr/bin/env bash
# 手元の Supabase をバックアップし、空のDBに復元して、件数と残高が一致するか確かめる。
# 認証アプリの秘密とセッションが入っていないこと、書き換えたファイルは復号できないことも確かめる
set -euo pipefail
cd "$(dirname "$0")/.."
host=postgresql://postgres:postgres@127.0.0.1:54322
psql() { docker exec supabase_db_rohingya-kaikei psql -qAtU postgres "$@"; }
dir=$(mktemp -d)
factor= session=
cleanup() {
  rm -rf "$dir"
  psql -c "drop database if exists restore_test"
  [ -z "$factor" ] || psql -c "delete from auth.mfa_factors where id = '$factor'"
  [ -z "$session" ] || psql -c "delete from auth.sessions where id = '$session'"
}
trap cleanup EXIT

# テスト用の鍵（本番の鍵は、バックアップを復元する人だけが持つ）
docker run --rm alpine:3 sh -c 'apk add -q --no-cache age >/dev/null && age-keygen 2>/dev/null' >"$dir/key.txt"
AGE_RECIPIENT=$(grep -o 'age1[0-9a-z]*' "$dir/key.txt" | head -1)
# 認証アプリとセッションの行を用意する（バックアップに入らないことを確かめるため）
factor=$(psql -c "insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
         select gen_random_uuid(), id, 'backup-test', 'totp', 'verified', now(), now(), 'BACKUPTESTSECRET' from auth.users limit 1 returning id")
session=$(psql -c "insert into auth.sessions (id, user_id, created_at, updated_at) select gen_random_uuid(), id, now(), now() from auth.users limit 1 returning id")

DB_URL=$host/postgres AGE_RECIPIENT=$AGE_RECIPIENT scripts/backup-db.sh "$dir/db.age"
if grep -aq 'accounting_transactions' "$dir/db.age"; then echo "暗号化されていません"; exit 1; fi

# 1バイト書き換えたファイルは復号できない（改ざんの検知）
cp "$dir/db.age" "$dir/tampered.age"
size=$(stat -c %s "$dir/tampered.age")
byte=$(od -An -tu1 -j $((size - 100)) -N1 "$dir/tampered.age" | tr -d ' ')
printf "\\$(printf '%03o' $((byte ^ 255)))" | dd of="$dir/tampered.age" bs=1 seek=$((size - 100)) conv=notrunc status=none
cmp -s "$dir/db.age" "$dir/tampered.age" && { echo "書き換えられていません"; exit 1; }
if scripts/age.sh -d -i "$dir/key.txt" <"$dir/tampered.age" >/dev/null 2>&1; then echo "書き換えたファイルが復号できてしまいました"; exit 1; fi

psql -c 'drop database if exists restore_test' -c 'create database restore_test'
psql -d restore_test -c 'drop schema public'
scripts/age.sh -d -i "$dir/key.txt" <"$dir/db.age" \
  | docker run --rm -i --network host postgres:17-alpine pg_restore --exit-on-error --no-owner --no-privileges -d "$host/restore_test"
summary="select (select count(*) || '/' || coalesce(sum(signed_amount), 0) from public.accounting_transactions), (select count(*) from public.audit_logs), (select count(*) from public.bank_accounts), (select count(*) from auth.users)"
before=$(psql -d postgres -c "$summary"); after=$(psql -d restore_test -c "$summary")
echo "元: $before / 復元後: $after"
[ "$before" = "$after" ]
secrets=$(psql -d restore_test -c "select (select count(*) from auth.mfa_factors) + (select count(*) from auth.sessions)")
echo "復元後の認証アプリとセッション: $secrets 件"
[ "$secrets" = "0" ]
