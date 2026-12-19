#!/usr/bin/env bash
# Storage の非公開バケットの画像（経費の領収書・送金報告のスクリーンショット・手動支出の領収書）を1つにまとめ、
# age で暗号化する。DB のバックアップ（scripts/backup-db.sh）と同じ公開鍵を使う。
# 使い方: DB_URL=... SUPABASE_URL=... SUPABASE_SECRET_KEY=... AGE_RECIPIENT=age1... scripts/backup-files.sh <出力ファイル>
# - 一覧は DB（storage.objects）から取り、画像は Storage の API で取る。平文の画像はディスクに書かない
# - 中身は tar（先頭に manifest.json）。戻すときは scripts/restore-files.sh を使う。Docker が必要
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:?出力ファイルを指定してください}
: "${DB_URL:?DB_URL が空です}" "${SUPABASE_URL:?SUPABASE_URL が空です}" "${SUPABASE_SECRET_KEY:?SUPABASE_SECRET_KEY が空です}"
: "${AGE_RECIPIENT:?AGE_RECIPIENT（age の公開鍵）が空です}"
case "$AGE_RECIPIENT" in age1*) ;; *) echo "AGE_RECIPIENT は age1 で始まる公開鍵にしてください（秘密鍵を入れないでください）" >&2; exit 1 ;; esac
export DB_URL SUPABASE_URL SUPABASE_SECRET_KEY
trap '[ $? -eq 0 ] || rm -f "$out"' EXIT # 途中で失敗したら、壊れたファイルを残さない
buckets="'receipts', 'payment-proofs', 'manual-receipts'"
# 接続文字列をコマンドの引数に出さないように、環境変数で渡す
list=$(docker run --rm --network host -e DB_URL -e Q="select bucket_id, name, coalesce(metadata->>'mimetype', ''), coalesce(metadata->>'size', '')
  from storage.objects where bucket_id in ($buckets) order by bucket_id, name" postgres:17-alpine \
  sh -c 'psql "$DB_URL" -qAt -F "$(printf "\t")" -v ON_ERROR_STOP=1 -c "$Q"')
count=$(printf '%s' "$list" | grep -c . || true)
printf '%s\n' "$list" | python3 -I scripts/storage-archive.py pack | scripts/age.sh -r "$AGE_RECIPIENT" >"$out"
if [ "$(head -c 21 "$out")" != "age-encryption.org/v1" ]; then
  echo "age で暗号化されていません" >&2
  exit 1
fi
echo "画像のバックアップを作成しました: $count 件、$(du -h "$out" | cut -f1)"
