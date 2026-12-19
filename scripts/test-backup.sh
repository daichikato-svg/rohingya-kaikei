#!/usr/bin/env bash
# 手元の Supabase をバックアップし、空のDBに復元して、件数と残高が一致するか確かめる。
# 認証アプリの秘密とセッションが入っていないこと、書き換えたファイルは復号できないことも確かめる。
# Storage の画像も暗号化してバックアップし、消してから戻すと同じ中身になることを確かめる
set -euo pipefail
cd "$(dirname "$0")/.."
host=postgresql://postgres:postgres@127.0.0.1:54322
psql() { docker exec supabase_db_rohingya-kaikei psql -qAtU postgres "$@"; }
dir=$(mktemp -d)
factor= session=
eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|SECRET_KEY)=')"
export SUPABASE_URL=$API_URL SUPABASE_SECRET_KEY=$SECRET_KEY
storage() { curl -sS -o /dev/null -w '%{http_code}' -H "apikey: $SECRET_KEY" -H "Authorization: Bearer $SECRET_KEY" "$@"; }
prefix="backup-test-$$"
cleanup() {
  rm -rf "$dir"
  for b in receipts manual-receipts; do
    storage -X DELETE -H 'Content-Type: application/json' -d "{\"prefixes\": [\"$prefix/a.png\", \"$prefix/b.pdf\"]}" "$API_URL/storage/v1/object/$b" >/dev/null || true
  done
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

# 画像のバックアップ ----------------------------------------------------------------
# 架空の画像を2つ置く（中身に目印の文字列を入れ、暗号化されていれば見えないことを確かめる）
{ echo "BACKUPTESTIMAGE-receipt"; head -c 2000 /dev/urandom; } >"$dir/a.png"
{ echo "BACKUPTESTIMAGE-manual"; head -c 3000 /dev/urandom; } >"$dir/b.pdf"
[ "$(storage -X POST -H 'Content-Type: image/png' --data-binary @"$dir/a.png" "$API_URL/storage/v1/object/receipts/$prefix/a.png")" = 200 ]
[ "$(storage -X POST -H 'Content-Type: application/pdf' --data-binary @"$dir/b.pdf" "$API_URL/storage/v1/object/manual-receipts/$prefix/b.pdf")" = 200 ]

DB_URL=$host/postgres AGE_RECIPIENT=$AGE_RECIPIENT scripts/backup-files.sh "$dir/files.age"
if grep -aq 'BACKUPTESTIMAGE\|manifest.json' "$dir/files.age"; then echo "画像が暗号化されていません"; exit 1; fi
listed=$(scripts/age.sh -d -i "$dir/key.txt" <"$dir/files.age" | tar -t)
echo "$listed" | grep -qx "files/receipts/$prefix/a.png"
echo "$listed" | grep -qx "files/manual-receipts/$prefix/b.pdf"

# 消してから戻すと、同じ中身と種類で読める
for f in receipts/$prefix/a.png manual-receipts/$prefix/b.pdf; do
  b=${f%%/*}
  storage -X DELETE -H 'Content-Type: application/json' -d "{\"prefixes\": [\"${f#*/}\"]}" "$API_URL/storage/v1/object/$b" >/dev/null
  [ "$(storage "$API_URL/storage/v1/object/authenticated/$f")" != 200 ]
done
scripts/restore-files.sh "$dir/key.txt" "$dir/files.age"
for f in receipts/$prefix/a.png manual-receipts/$prefix/b.pdf; do
  curl -sSf -H "apikey: $SECRET_KEY" -H "Authorization: Bearer $SECRET_KEY" "$API_URL/storage/v1/object/authenticated/$f" -o "$dir/restored"
  cmp "$dir/restored" "$dir/$(basename "$f")"
done
types=$(psql -c "select string_agg(metadata->>'mimetype', ',' order by bucket_id) from storage.objects where name like '$prefix/%'")
echo "戻した画像の種類: $types"
[ "$types" = "application/pdf,image/png" ]

# 書き換えた画像のバックアップは、最後まで戻せずに失敗する（age が改ざんを検知する）
cp "$dir/files.age" "$dir/files-tampered.age"
size=$(stat -c %s "$dir/files-tampered.age")
byte=$(od -An -tu1 -j $((size - 50)) -N1 "$dir/files-tampered.age" | tr -d ' ')
printf "\\$(printf '%03o' $((byte ^ 255)))" | dd of="$dir/files-tampered.age" bs=1 seek=$((size - 50)) conv=notrunc status=none
if scripts/restore-files.sh "$dir/key.txt" "$dir/files-tampered.age" 2>/dev/null; then echo "書き換えた画像のバックアップが戻せてしまいました"; exit 1; fi
echo "画像のバックアップと復元: OK"
