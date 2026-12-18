#!/usr/bin/env bash
# DB をダンプして暗号化する。使い方: DB_URL=... PASSPHRASE=... scripts/backup-db.sh <出力ファイル>
# 平文のダンプはディスクに書かない。Docker が必要
set -euo pipefail
out=${1:?出力ファイルを指定してください}
: "${DB_URL:?DB_URL が空です}" "${PASSPHRASE:?PASSPHRASE が空です}"
export DB_URL PASSPHRASE
docker run --rm --network host -e DB_URL postgres:17-alpine \
  sh -c 'pg_dump "$DB_URL" --format=custom --no-owner --schema=public --schema=private --schema=auth' \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:PASSPHRASE -out "$out"
# 復号でき、台帳が含まれていることを確認する
# 目録は一度変数に受ける（grep -q が途中で読むのをやめると、書き込み側が broken pipe で失敗するため）
toc=$(openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:PASSPHRASE -in "$out" \
  | docker run --rm -i postgres:17-alpine pg_restore --list)
if ! grep -q 'TABLE DATA public accounting_transactions' <<<"$toc"; then
  echo "バックアップに台帳が含まれていません" >&2
  exit 1
fi
echo "バックアップを作成しました: $(du -h "$out" | cut -f1)"
