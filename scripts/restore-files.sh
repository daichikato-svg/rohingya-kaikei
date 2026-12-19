#!/usr/bin/env bash
# scripts/backup-files.sh で作った画像のバックアップを復号し、Storage に戻す。
# 使い方: SUPABASE_URL=... SUPABASE_SECRET_KEY=... scripts/restore-files.sh <age の秘密鍵のファイル> <バックアップ>
# - バケット（receipts・payment-proofs・manual-receipts）は、先にマイグレーションで作っておく
# - 同じパスの画像は上書きする（やり直しても重複しない）。平文の画像はディスクに書かない
# - 一覧と中身が合わない、改ざんされている（age が復号を拒む）ときは途中で止まる
set -euo pipefail
cd "$(dirname "$0")/.."
key=${1:?age の秘密鍵のファイルを指定してください}
file=${2:?バックアップのファイルを指定してください}
: "${SUPABASE_URL:?SUPABASE_URL が空です}" "${SUPABASE_SECRET_KEY:?SUPABASE_SECRET_KEY が空です}"
export SUPABASE_URL SUPABASE_SECRET_KEY
scripts/age.sh -d -i "$key" <"$file" | python3 -I scripts/storage-archive.py unpack
