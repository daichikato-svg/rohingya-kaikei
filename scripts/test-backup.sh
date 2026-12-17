#!/usr/bin/env bash
# 手元の Supabase をバックアップし、空のDBに復元して、件数と残高が一致するか確かめる
set -euo pipefail
cd "$(dirname "$0")/.."
host=postgresql://postgres:postgres@127.0.0.1:54322
psql() { docker exec supabase_db_rohingya-kaikei psql -qAtU postgres "$@"; }
dir=$(mktemp -d)
trap 'rm -rf "$dir"; psql -c "drop database if exists restore_test"' EXIT
export PASSPHRASE=local-test-only
DB_URL=$host/postgres scripts/backup-db.sh "$dir/db.enc"
if grep -aq 'accounting_transactions' "$dir/db.enc"; then echo "暗号化されていません"; exit 1; fi

psql -c 'drop database if exists restore_test' -c 'create database restore_test'
psql -d restore_test -c 'drop schema public'
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:PASSPHRASE -in "$dir/db.enc" \
  | docker run --rm -i --network host postgres:17-alpine pg_restore --exit-on-error --no-owner --no-privileges -d "$host/restore_test"
summary="select (select count(*) || '/' || coalesce(sum(signed_amount), 0) from public.accounting_transactions), (select count(*) from public.audit_logs), (select count(*) from public.bank_accounts), (select count(*) from auth.users)"
before=$(psql -d postgres -c "$summary"); after=$(psql -d restore_test -c "$summary")
echo "元: $before / 復元後: $after"
[ "$before" = "$after" ]
