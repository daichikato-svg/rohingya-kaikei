"""画像（Storage の非公開バケット）のバックアップと復元で、Storage を読み書きする部分。

画像の保存先は今は Supabase Storage。保存先を変えるときは、このファイルの「Storage の読み書き」の3つの関数
（list_objects・read_object・write_object）だけを直す。scripts/backup-files.sh と scripts/restore-files.sh から呼ぶ。

  list                               : 画像の一覧（bucket/path TAB 大きさ）を標準出力に書く
  backup <公開鍵> <bucket/path> <出力> : 画像を読み、age で暗号化して <出力> に書く（成功したときだけ）
  restore <秘密鍵> <入力> <bucket/path>: <入力> を age で復号し、Storage に書く（復号できたときだけ）
  mark-backed-up                     : 標準入力の bucket/path（1行に1つ）を、B2 に送ったと DB に記録する（#100）。
                                       新しく記録した件数を標準出力に書く

平文の画像はディスクに書かない（メモリの中だけで暗号化・復号する）。途中で失敗したら何も書かない。
環境変数 SUPABASE_URL と SUPABASE_SECRET_KEY が必要。
"""

import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import NoReturn

BUCKETS = ("receipts", "payment-proofs", "manual-receipts")
# アプリが保存する形式（lib/files.ts の FILE_TYPES）。復元のときは拡張子から種類を決める
TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "pdf": "application/pdf"}
# アプリが作るパスは uuid と拡張子だけ。想定外の文字や「..」は受け付けない
SEGMENT = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9._-]*$")
AGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "age.sh")


def fail(message: str) -> NoReturn:
    print(message, file=sys.stderr)
    sys.exit(1)


def split_key(key: str) -> tuple[str, str]:
    bucket, _, path = key.partition("/")
    if bucket not in BUCKETS or not path or not all(SEGMENT.match(p) for p in path.split("/")):
        fail(f"想定外の画像のパスです: {key}")
    return bucket, path


# ---- Storage の読み書き（Supabase Storage の API） ---------------------------------------------

def _request(method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> bytes:
    key = os.environ.get("SUPABASE_SECRET_KEY", "")
    base = os.environ.get("SUPABASE_URL", "")
    if not key or not base:
        fail("SUPABASE_URL と SUPABASE_SECRET_KEY を指定してください")
    req = urllib.request.Request(base.rstrip("/") + "/storage/v1/" + path, data=body, method=method,
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.read()
    except urllib.error.HTTPError as e:
        # 応答の本文や鍵は出さない。パスは uuid だけで個人情報を含まない
        fail(f"Storage の {method} に失敗しました（{e.code}）: {urllib.parse.unquote(path)}")
    except urllib.error.URLError as e:
        fail(f"Storage に接続できません: {e.reason}")


def list_objects() -> list[tuple[str, int | None]]:
    """すべてのバケットの画像を (bucket/path, 大きさ) で返す。フォルダーはたどる"""
    found: list[tuple[str, int | None]] = []
    for bucket in BUCKETS:
        folders = [""]
        while folders:
            prefix = folders.pop()
            offset = 0
            while True:
                body = json.dumps({"prefix": prefix, "limit": 1000, "offset": offset, "sortBy": {"column": "name", "order": "asc"}})
                items = json.loads(_request("POST", f"object/list/{bucket}", body.encode(), {"Content-Type": "application/json"}))
                for item in items:
                    name = f"{prefix}{item['name']}"
                    if item.get("id") is None:
                        folders.append(name + "/")
                    else:
                        size = (item.get("metadata") or {}).get("size")
                        found.append((f"{bucket}/{name}", int(size) if size is not None else None))
                if len(items) < 1000:
                    break
                offset += 1000
    return sorted(found)


def read_object(key: str) -> bytes:
    bucket, path = split_key(key)
    return _request("GET", f"object/authenticated/{bucket}/{urllib.parse.quote(path)}")


def write_object(key: str, data: bytes) -> None:
    bucket, path = split_key(key)
    mimetype = TYPES.get(path.rsplit(".", 1)[-1].lower())
    if mimetype is None:
        fail(f"想定外の形式です: {key}")
    # 同じパスの画像は上書きする（パスは uuid で、同じパスの画像は同じもの。やり直しても重複しない）
    _request("POST", f"object/{bucket}/{urllib.parse.quote(path)}", data, {"Content-Type": mimetype, "x-upsert": "true"})


# ---- DB への記録（バックアップ済みの印。#100） -------------------------------------------------

def _rpc(name: str, args: dict) -> object:
    key = os.environ.get("SUPABASE_SECRET_KEY", "")
    base = os.environ.get("SUPABASE_URL", "")
    if not key or not base:
        fail("SUPABASE_URL と SUPABASE_SECRET_KEY を指定してください")
    req = urllib.request.Request(base.rstrip("/") + "/rest/v1/rpc/" + name, data=json.dumps(args).encode(), method="POST",
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(res.read() or b"null")
    except urllib.error.HTTPError as e:
        # 応答の本文や鍵は出さない
        fail(f"DB 関数 {name} の呼び出しに失敗しました（{e.code}）")
    except urllib.error.URLError as e:
        fail(f"DB に接続できません: {e.reason}")


def mark_backed_up(keys: list[str]) -> int:
    """B2 に置いたことを確かめた画像に、DB でバックアップ済みの印を付ける。新しく印を付けた件数を返す"""
    for key in keys:
        split_key(key)
    count = 0
    for i in range(0, len(keys), 500):
        count += int(_rpc("mark_images_backed_up", {"p_paths": keys[i:i + 500]}) or 0)
    return count


# ---- 暗号化と復号 -------------------------------------------------------------------------

def age(args: list[str], data: bytes) -> bytes:
    done = subprocess.run([AGE, *args], input=data, capture_output=True)
    if done.returncode != 0:
        fail("age で暗号化・復号できませんでした（鍵が違うか、ファイルが壊れているか書き換えられています）")
    return done.stdout


def write_file(path: str, data: bytes) -> None:
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def main(argv: list[str]) -> None:
    if argv == ["list"]:
        for key, size in list_objects():
            print(f"{key}\t{'' if size is None else size}")
    elif len(argv) == 4 and argv[0] == "backup":
        recipient, key, out = argv[1:]
        split_key(key)
        data = read_object(key)
        encrypted = age(["-r", recipient], data)
        if not encrypted.startswith(b"age-encryption.org/v1"):
            fail("age で暗号化されていません")
        write_file(out, encrypted)
    elif len(argv) == 4 and argv[0] == "restore":
        identity, src, key = argv[1:]
        split_key(key)
        with open(src, "rb") as f:
            write_object(key, age(["-d", "-i", identity], f.read()))
    elif argv == ["mark-backed-up"]:
        print(mark_backed_up([line.strip() for line in sys.stdin if line.strip()]))
    else:
        fail("使い方: storage_files.py list | backup <公開鍵> <bucket/path> <出力> | restore <秘密鍵> <入力> <bucket/path> | mark-backed-up")


if __name__ == "__main__":
    main(sys.argv[1:])
