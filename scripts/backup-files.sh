#!/usr/bin/env bash
# Storage の非公開バケットの画像（経費の領収書・送金報告のスクリーンショット・手動支出の領収書）を、1枚ずつ age で
# 暗号化して Backblaze B2 に置く。まだ置いていない画像だけを送る（差分）。DB のバックアップと同じ公開鍵を使う。
# 使い方: SUPABASE_URL=... SUPABASE_SECRET_KEY=... AGE_RECIPIENT=age1... B2_KEY_ID=... B2_APPLICATION_KEY=... \
#         B2_BUCKET=... B2_ENDPOINT=https://s3.<リージョン>.backblazeb2.com scripts/backup-files.sh
# - B2 の設定がなければ、画像のバックアップを飛ばして正常に終わる（DB のバックアップは別の工程なので止めない）
# - 平文の画像はディスクに書かない（暗号化したものだけを一時ファイルに書いて送る）
# - Storage の読み書きは scripts/storage_files.py、置き場所の読み書きは scripts/backup-remote.sh にまとめてある
# - 送ったあとに B2 の一覧を取り直し、B2 にあることを確かめた画像を DB に記録する（mark_images_backed_up。#100）。
#   前回までに送ったが、まだ記録されていない画像もここで記録する。記録された画像だけを、アプリで保存先から外せる
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/backup-remote.sh
if ! remote_setup; then
  echo "::notice::B2 のシークレット（B2_KEY_ID・B2_APPLICATION_KEY・B2_BUCKET・B2_ENDPOINT）が未設定のため、画像のバックアップを飛ばしました"
  exit 0
fi
: "${SUPABASE_URL:?SUPABASE_URL が空です}" "${SUPABASE_SECRET_KEY:?SUPABASE_SECRET_KEY が空です}"
: "${AGE_RECIPIENT:?AGE_RECIPIENT（age の公開鍵）が空です}"
case "$AGE_RECIPIENT" in age1*) ;; *) echo "AGE_RECIPIENT は age1 で始まる公開鍵にしてください（秘密鍵を入れないでください）" >&2; exit 1 ;; esac
export SUPABASE_URL SUPABASE_SECRET_KEY
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

python3 -I scripts/storage_files.py list | cut -f1 | sort >"$work/storage"
remote_list >"$work/remote"
comm -23 "$work/storage" "$work/remote" >"$work/new"     # Storage にあって、まだ置いていない画像
comm -13 "$work/storage" "$work/remote" >"$work/gone"    # 置いてあるが、Storage にはもうない画像（保管期間で消したものなど）
sent=0
while IFS= read -r key; do
  python3 -I scripts/storage_files.py backup "$AGE_RECIPIENT" "$key" "$work/enc" </dev/null
  remote_put "$key" "$work/enc" </dev/null
  rm -f "$work/enc"
  sent=$((sent + 1))
done <"$work/new"
# 送れたかどうかは、B2 の一覧を取り直して確かめる（送る処理が成功と言っただけでは記録しない）
remote_list >"$work/remote_after"
comm -12 "$work/storage" "$work/remote_after" >"$work/confirmed"
marked=$(python3 -I scripts/storage_files.py mark-backed-up <"$work/confirmed")
echo "画像のバックアップ: Storage $(wc -l <"$work/storage") 件、新しく送った画像 $sent 件、Storage にない画像 $(wc -l <"$work/gone") 件、バックアップ済みとして新しく記録した画像 $marked 件"
