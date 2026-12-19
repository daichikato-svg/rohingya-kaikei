#!/usr/bin/env bash
# DB をダンプして暗号化する。使い方: DB_URL=... AGE_RECIPIENT=age1... scripts/backup-db.sh <出力ファイル>
# - 暗号化は age の公開鍵で行う。復号に使う秘密鍵は、バックアップを作る側（GitHub Actions）には置かない。
#   age は改ざんも検知する（書き換えたファイルは復号できない）
# - 認証アプリの秘密・ログイン中のセッション・使い捨てのトークンは入れない。漏れたときに、会計担当者の
#   認証コードを作れたり、ログイン中の会員になりすませたりしないようにするため。復元後は、会計担当者が
#   認証アプリを登録し直し、全員がログインし直す
# - 平文のダンプはディスクに書かない。Docker が必要
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:?出力ファイルを指定してください}
: "${DB_URL:?DB_URL が空です}" "${AGE_RECIPIENT:?AGE_RECIPIENT（age の公開鍵）が空です}"
case "$AGE_RECIPIENT" in age1*) ;; *) echo "AGE_RECIPIENT は age1 で始まる公開鍵にしてください（秘密鍵を入れないでください）" >&2; exit 1 ;; esac
export DB_URL
toc=$(mktemp)
trap 'rm -f "$toc"' EXIT
docker run --rm --network host -e DB_URL postgres:17-alpine \
  sh -c 'pg_dump "$DB_URL" --format=custom --no-owner --schema=public --schema=private --schema=auth \
    --exclude-table-data=auth.mfa_factors --exclude-table-data=auth.mfa_challenges --exclude-table-data=auth.mfa_amr_claims \
    --exclude-table-data=auth.sessions --exclude-table-data=auth.refresh_tokens \
    --exclude-table-data=auth.one_time_tokens --exclude-table-data=auth.flow_state' \
  | tee >(docker run --rm -i postgres:17-alpine pg_restore --list >"$toc") \
  | scripts/age.sh -r "$AGE_RECIPIENT" >"$out"
wait
# 暗号化されていて、台帳が含まれ、認証アプリの秘密が含まれていないことを確かめる
if [ "$(head -c 21 "$out")" != "age-encryption.org/v1" ]; then
  echo "age で暗号化されていません" >&2
  exit 1
fi
if ! grep -q 'TABLE DATA public accounting_transactions' "$toc"; then
  echo "バックアップに台帳が含まれていません" >&2
  exit 1
fi
if grep -Eq 'TABLE DATA auth (mfa_factors|sessions|refresh_tokens)' "$toc"; then
  echo "バックアップに認証アプリの秘密かセッションが含まれています" >&2
  exit 1
fi
echo "バックアップを作成しました: $(du -h "$out" | cut -f1)"
