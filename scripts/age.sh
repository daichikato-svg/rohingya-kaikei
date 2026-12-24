#!/usr/bin/env bash
# age（暗号化ツール）を動かす。PC に入っていなければ Docker の中で動かす（PC に追加のインストールをしない）。
# 標準入力から読み、標準出力に書く。-i で鍵のファイルを渡すときは、そのファイルのフォルダを読み取り専用で見せる
set -euo pipefail
if command -v age >/dev/null 2>&1; then exec age "$@"; fi
mounts=()
prev=
for a in "$@"; do
  if [ "$prev" = "-i" ]; then mounts+=(-v "$(cd "$(dirname "$a")" && pwd):$(cd "$(dirname "$a")" && pwd):ro"); fi
  prev=$a
done
args=()
prev=
for a in "$@"; do
  if [ "$prev" = "-i" ]; then a="$(cd "$(dirname "$a")" && pwd)/$(basename "$a")"; fi
  args+=("$a")
  prev=$a
done
exec docker run --rm -i "${mounts[@]}" alpine:3 sh -c 'apk add -q --no-cache age >/dev/null && exec age "$@"' age "${args[@]}"
