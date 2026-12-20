#!/usr/bin/env bash
# scripts/backup-files.sh で置いた画像を、復号して Storage に戻す。
# 使い方: SUPABASE_URL=... SUPABASE_SECRET_KEY=... B2_KEY_ID=... B2_APPLICATION_KEY=... B2_BUCKET=... B2_ENDPOINT=... \
#         scripts/restore-files.sh <age の秘密鍵のファイル> [<バケット>/<パス> ...]
#         scripts/restore-files.sh --to <フォルダー> <age の秘密鍵のファイル> <バケット>/<パス> ...
# - パスを指定しなければ、置いてある画像をすべて戻す。バケットは、先にマイグレーションで作っておく
# - --to を付けると、Storage には戻さず、手元のフォルダーに復号して書く（保存先から外した画像を取り出すとき。#100）。
#   このときは SUPABASE_URL・SUPABASE_SECRET_KEY は要らない。書いたファイルは平文なので、使い終わったら消す
# - 同じパスの画像は上書きする（途中で止まっても、やり直せる）。平文の画像はディスクに書かない
# - 復号できない（鍵が違う・書き換えられている）画像があれば、その画像は戻さずに止まる
set -euo pipefail
out=
if [ "${1:-}" = "--to" ]; then
  out=${2:?取り出す先のフォルダーを指定してください}
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
  shift 2
fi
key=${1:?age の秘密鍵のファイルを指定してください}
[ -f "$key" ] || { echo "秘密鍵のファイルがありません: $key" >&2; exit 1; }
key="$(cd "$(dirname "$key")" && pwd)/$(basename "$key")"  # 下で移動するので、先に絶対パスにする
shift
cd "$(dirname "$0")/.."
. scripts/backup-remote.sh
remote_setup || { echo "B2 のシークレットを指定してください" >&2; exit 1; }
if [ -n "$out" ]; then
  [ $# -gt 0 ] || { echo "--to のときは、取り出す画像のパス（<バケット>/<パス>）を指定してください" >&2; exit 1; }
else
  : "${SUPABASE_URL:?SUPABASE_URL が空です}" "${SUPABASE_SECRET_KEY:?SUPABASE_SECRET_KEY が空です}"
  export SUPABASE_URL SUPABASE_SECRET_KEY
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ $# -gt 0 ]; then printf '%s\n' "$@" >"$work/list"; else remote_list >"$work/list"; fi
restored=0
while IFS= read -r path; do
  remote_get "$path" "$work/enc" </dev/null
  if [ -n "$out" ]; then
    # パスは storage_files.py と同じ形だけを受け付ける（「..」などで手元のほかの場所に書かない）
    case "$path" in receipts/*|payment-proofs/*|manual-receipts/*) ;; *) echo "想定外の画像のパスです: $path" >&2; exit 1 ;; esac
    if printf '%s' "$path" | grep -qE '(^|/)\.\.?(/|$)|[^A-Za-z0-9._/-]'; then echo "想定外の画像のパスです: $path" >&2; exit 1; fi
    mkdir -p "$(dirname "$out/$path")"
    # 復号できたときだけ書く（age が改ざんを検知したら、途中まで書いたものを残さない）
    if ! scripts/age.sh -d -i "$key" <"$work/enc" >"$out/$path.part"; then
      rm -f "$out/$path.part"
      echo "復号できませんでした（鍵が違うか、ファイルが壊れているか書き換えられています）: $path" >&2
      exit 1
    fi
    mv "$out/$path.part" "$out/$path"
  else
    python3 -I scripts/storage_files.py restore "$key" "$work/enc" "$path" </dev/null
  fi
  rm -f "$work/enc"
  restored=$((restored + 1))
done <"$work/list"
if [ -n "$out" ]; then echo "画像 $restored 件を $out に取り出しました（平文です。使い終わったら消してください）"; else echo "画像 $restored 件を戻しました"; fi
