#!/usr/bin/env bash
# scripts/backup-files.sh で置いた画像を、復号して Storage に戻す。
# 使い方: SUPABASE_URL=... SUPABASE_SECRET_KEY=... B2_KEY_ID=... B2_APPLICATION_KEY=... B2_BUCKET=... B2_ENDPOINT=... \
#         scripts/restore-files.sh <age の秘密鍵のファイル> [<バケット>/<パス> ...]
# - パスを指定しなければ、置いてある画像をすべて戻す。バケットは、先にマイグレーションで作っておく
# - 同じパスの画像は上書きする（途中で止まっても、やり直せる）。平文の画像はディスクに書かない
# - 復号できない（鍵が違う・書き換えられている）画像があれば、その画像は戻さずに止まる
set -euo pipefail
key=${1:?age の秘密鍵のファイルを指定してください}
[ -f "$key" ] || { echo "秘密鍵のファイルがありません: $key" >&2; exit 1; }
key="$(cd "$(dirname "$key")" && pwd)/$(basename "$key")"  # 下で移動するので、先に絶対パスにする
shift
cd "$(dirname "$0")/.."
. scripts/backup-remote.sh
remote_setup || { echo "B2 のシークレットを指定してください" >&2; exit 1; }
: "${SUPABASE_URL:?SUPABASE_URL が空です}" "${SUPABASE_SECRET_KEY:?SUPABASE_SECRET_KEY が空です}"
export SUPABASE_URL SUPABASE_SECRET_KEY
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ $# -gt 0 ]; then printf '%s\n' "$@" >"$work/list"; else remote_list >"$work/list"; fi
restored=0
while IFS= read -r path; do
  remote_get "$path" "$work/enc" </dev/null
  python3 -I scripts/storage_files.py restore "$key" "$work/enc" "$path" </dev/null
  rm -f "$work/enc"
  restored=$((restored + 1))
done <"$work/list"
echo "画像 $restored 件を戻しました"
