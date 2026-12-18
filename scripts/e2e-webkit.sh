#!/usr/bin/env bash
# iPhone Safari と同じエンジン（WebKit）で E2E を動かす。ブラウザだけを Docker の中で動かし、PC に追加のインストールをしない
set -euo pipefail
version=$(node -p "require('@playwright/test/package.json').version")
name=kaikei-e2e-webkit
docker run -d --rm --init --name "$name" -p 127.0.0.1:3202:3202 "mcr.microsoft.com/playwright:v$version-noble" \
  npx -y "playwright@$version" run-server --port 3202 --host 0.0.0.0 >/dev/null
trap 'docker stop "$name" >/dev/null' EXIT
# ポート 3201 は npm run preview が使うので 3202 にする
ready=
for _ in $(seq 60); do
  if docker logs "$name" 2>&1 | grep Listening >/dev/null; then ready=1; break; fi
  sleep 1
done
[ -n "$ready" ] || { echo "Playwright のブラウザサーバーが起動しませんでした" >&2; docker logs "$name" >&2; exit 1; }
# コンテナ内のブラウザから、このPCの localhost（アプリと Supabase）につなぐ
export PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>'
E2E_BROWSER=webkit PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3202/ npx playwright test "$@"
