#!/usr/bin/env bash
# 手元の Supabase をバックアップし、空のDBに復元して、件数と残高が一致するか確かめる。
# 認証アプリの秘密とセッションが入っていないこと、書き換えたファイルは復号できないことも確かめる。
# Storage の画像は1枚ずつ暗号化して（B2 の代わりに手元のフォルダーへ）置き、2回目からは新しい画像だけを送ること、
# 消してから戻すと同じ中身になること、書き換えた画像は戻さないことを確かめる。
# 送ったあと、B2 にあることを確かめた画像だけに DB でバックアップ済みの印が付くこと（#100）も確かめる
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
  for b in receipts manual-receipts payment-proofs; do
    storage -X DELETE -H 'Content-Type: application/json' -d "{\"prefixes\": [\"$prefix/a.png\", \"$prefix/b.pdf\", \"$prefix/c.webp\"]}" "$API_URL/storage/v1/object/$b" >/dev/null || true
  done
  psql -c "drop database if exists restore_test"
  [ -z "$factor" ] || psql -c "delete from auth.mfa_factors where id = '$factor'"
  [ -z "$session" ] || psql -c "delete from auth.sessions where id = '$session'"
  psql -c "delete from public.manual_expenses where receipt_path like '$prefix/%'"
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
# B2 の代わりに、手元のフォルダーに置く（BACKUP_FILES_DIR）。B2 との通信そのものは確かめない
export BACKUP_FILES_DIR=$dir/b2
put() { [ "$(storage -X POST -H "Content-Type: $2" --data-binary @"$3" "$API_URL/storage/v1/object/$1")" = 200 ]; }
backup_files() { AGE_RECIPIENT=$AGE_RECIPIENT scripts/backup-files.sh | while IFS= read -r l; do echo "$l" >&2; echo "$l"; done | grep -o '新しく送った画像 [0-9]* 件'; }
# 架空の画像を置く（中身に目印の文字列を入れ、暗号化されていれば見えないことを確かめる）
{ echo "BACKUPTESTIMAGE-receipt"; head -c 2000 /dev/urandom; } >"$dir/a.png"
{ echo "BACKUPTESTIMAGE-manual"; head -c 3000 /dev/urandom; } >"$dir/b.pdf"
{ echo "BACKUPTESTIMAGE-proof"; head -c 1000 /dev/urandom; } >"$dir/c.webp"
put "receipts/$prefix/a.png" image/png "$dir/a.png"
put "manual-receipts/$prefix/b.pdf" application/pdf "$dir/b.pdf"
# DB の記録：b.pdf は Storage にある手動支出の領収書。missing.pdf は記録だけあって Storage にない（送れない）
for name in b.pdf missing.pdf; do
  psql -c "insert into public.manual_expenses (category_id, title, paid_on, amount, created_by, receipt_path)
           select (select id from public.categories where kind = 'manual_expense' limit 1), 'backup-test', current_date, 1, (select id from public.profiles limit 1), '$prefix/$name'"
done
backed_up() { psql -c "select receipt_path || ':' || (receipt_backed_up_at is not null) from public.manual_expenses where receipt_path like '$prefix/%' order by 1" | tr '\n' ' '; }
[ "$(backed_up)" = "$prefix/b.pdf:false $prefix/missing.pdf:false " ]

# B2 の設定がなければ飛ばし、失敗にしない
skipped=$(env -u BACKUP_FILES_DIR -u B2_KEY_ID -u B2_APPLICATION_KEY -u B2_BUCKET -u B2_ENDPOINT scripts/backup-files.sh)
echo "$skipped" | grep -q '画像のバックアップを飛ばしました'

# 1回目はすべて送る。1枚ずつ暗号化されている
first=$(backup_files)
a=$BACKUP_FILES_DIR/files/receipts/$prefix/a.png.age
[ -f "$a" ] && [ -f "$BACKUP_FILES_DIR/files/manual-receipts/$prefix/b.pdf.age" ]
[ "$(head -c 21 "$a")" = "age-encryption.org/v1" ]
# B2 に置いた画像だけに、バックアップ済みの印が付く
[ "$(backed_up)" = "$prefix/b.pdf:true $prefix/missing.pdf:false " ]
if grep -raq 'BACKUPTESTIMAGE' "$BACKUP_FILES_DIR"; then echo "画像が暗号化されていません"; exit 1; fi
# 2回目は送らない（差分）。置いたものは書き換えない
before_a=$(stat -c %Y-%s "$a")
[ "$(backup_files)" = "新しく送った画像 0 件" ]
[ "$(stat -c %Y-%s "$a")" = "$before_a" ]
# 前回までに送ったが印が付いていない画像（印を付ける前に止まったときなど）は、送り直さずに印だけ付ける
psql -c "update public.manual_expenses set receipt_backed_up_at = null where receipt_path = '$prefix/b.pdf'"
[ "$(backup_files)" = "新しく送った画像 0 件" ]
[ "$(backed_up)" = "$prefix/b.pdf:true $prefix/missing.pdf:false " ]
# 新しい画像だけを送る
put "payment-proofs/$prefix/c.webp" image/webp "$dir/c.webp"
[ "$(backup_files)" = "新しく送った画像 1 件" ]
echo "1回目: $first / 2回目: 0 件 / 追加後: 1 件"

# 消してから戻すと、同じ中身と種類で読める
keys=("receipts/$prefix/a.png" "manual-receipts/$prefix/b.pdf" "payment-proofs/$prefix/c.webp")
for f in "${keys[@]}"; do
  storage -X DELETE -H 'Content-Type: application/json' -d "{\"prefixes\": [\"${f#*/}\"]}" "$API_URL/storage/v1/object/${f%%/*}" >/dev/null
  [ "$(storage "$API_URL/storage/v1/object/authenticated/$f")" != 200 ]
done
scripts/restore-files.sh "$dir/key.txt" "${keys[@]}"
for f in "${keys[@]}"; do
  curl -sSf -H "apikey: $SECRET_KEY" -H "Authorization: Bearer $SECRET_KEY" "$API_URL/storage/v1/object/authenticated/$f" -o "$dir/restored"
  cmp "$dir/restored" "$dir/$(basename "$f")"
done
types=$(psql -c "select string_agg(metadata->>'mimetype', ',' order by bucket_id) from storage.objects where name like '$prefix/%'")
echo "戻した画像の種類: $types"
[ "$types" = "application/pdf,image/webp,image/png" ]  # manual-receipts, payment-proofs, receipts の順

# 保存先から外した画像の取り出し（#100）：Storage には戻さず、手元のフォルダーに同じ中身で書く
scripts/restore-files.sh --to "$dir/out" "$dir/key.txt" "receipts/$prefix/a.png" "payment-proofs/$prefix/c.webp"
cmp "$dir/out/receipts/$prefix/a.png" "$dir/a.png"
cmp "$dir/out/payment-proofs/$prefix/c.webp" "$dir/c.webp"
if scripts/restore-files.sh --to "$dir/out" "$dir/key.txt" "receipts/../x.png" 2>/dev/null; then echo "想定外のパスに書けてしまいました"; exit 1; fi

# 書き換えた画像は戻さずに止まる（age が改ざんを検知する）
storage -X DELETE -H 'Content-Type: application/json' -d "{\"prefixes\": [\"$prefix/a.png\"]}" "$API_URL/storage/v1/object/receipts" >/dev/null
size=$(stat -c %s "$a")
byte=$(od -An -tu1 -j $((size - 10)) -N1 "$a" | tr -d ' ')
printf "\\$(printf '%03o' $((byte ^ 255)))" | dd of="$a" bs=1 seek=$((size - 10)) conv=notrunc status=none
if scripts/restore-files.sh "$dir/key.txt" "receipts/$prefix/a.png" 2>/dev/null; then echo "書き換えた画像が戻せてしまいました"; exit 1; fi
[ "$(storage "$API_URL/storage/v1/object/authenticated/receipts/$prefix/a.png")" != 200 ]
rm -rf "$dir/out"
if scripts/restore-files.sh --to "$dir/out" "$dir/key.txt" "receipts/$prefix/a.png" 2>/dev/null; then echo "書き換えた画像を取り出せてしまいました"; exit 1; fi
[ ! -e "$dir/out/receipts/$prefix/a.png" ] && [ ! -e "$dir/out/receipts/$prefix/a.png.part" ]
echo "画像のバックアップと復元: OK"
