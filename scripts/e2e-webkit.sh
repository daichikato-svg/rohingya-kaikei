#!/usr/bin/env bash
# iPhone Safari と同じエンジン（WebKit）で E2E を動かす。ブラウザだけを Docker の中で動かし、PC に追加のインストールをしない
set -euo pipefail
version=$(node -p "require('@playwright/test/package.json').version")
name=kaikei-e2e-webkit
docker run -d --rm --init --name "$name" -p 127.0.0.1:3201:3201 "mcr.microsoft.com/playwright:v$version-noble" \
  npx -y "playwright@$version" run-server --port 3201 --host 0.0.0.0 >/dev/null
trap 'docker stop "$name" >/dev/null' EXIT
for _ in $(seq 60); do docker logs "$name" 2>&1 | grep -q Listening && break; sleep 1; done
# コンテナ内のブラウザから、このPCの localhost（アプリと Supabase）につなぐ
export PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>'
E2E_BROWSER=webkit PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3201/ npx playwright test "$@"
