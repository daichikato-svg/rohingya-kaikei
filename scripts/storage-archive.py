"""Storage の画像を tar にまとめる（pack）、tar から Storage に戻す（unpack）。

scripts/backup-files.sh と scripts/restore-files.sh から呼ぶ。標準入出力だけを使い、画像をディスクに書かない
（平文の画像は個人情報なので、暗号化の前後でファイルに残さない）。

  pack   : 標準入力の一覧（bucket TAB path TAB mimetype TAB size）の画像を取得し、tar を標準出力に書く
  unpack : 標準入力の tar を読み、画像を Storage にアップロードする

環境変数 SUPABASE_URL と SUPABASE_SECRET_KEY（Storage を読み書きできる secret key）が必要。
"""

import io
import json
import os
import re
import sys
import tarfile
import urllib.error
import urllib.parse
import urllib.request

BUCKETS = ("receipts", "payment-proofs", "manual-receipts")
MANIFEST = "manifest.json"
# アプリが作るパスは uuid と拡張子だけ。想定外の文字や「..」は受け付けない（tar の展開先をずらさないため）
SEGMENT = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9._-]*$")


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(1)


def env(name: str) -> str:
    value = os.environ.get(name, "")
    if not value:
        fail(f"{name} が空です")
    return value


def check_path(bucket: str, path: str) -> None:
    if bucket not in BUCKETS:
        fail(f"想定外のバケットです: {bucket}")
    parts = path.split("/")
    if not all(SEGMENT.match(p) and p not in (".", "..") for p in parts):
        fail(f"想定外のパスです: {bucket}/{path}")


def request(method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> bytes:
    key = env("SUPABASE_SECRET_KEY")
    url = env("SUPABASE_URL").rstrip("/") + "/storage/v1/" + path
    req = urllib.request.Request(url, data=body, method=method,
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.read()
    except urllib.error.HTTPError as e:
        # 応答の本文や URL の鍵は出さない。パスは uuid だけで個人情報を含まない
        fail(f"Storage の {method} に失敗しました（{e.code}）: {urllib.parse.unquote(path.split('?')[0])}")
    except urllib.error.URLError as e:
        fail(f"Storage に接続できません: {e.reason}")
    raise AssertionError


def quote(bucket: str, path: str) -> str:
    return urllib.parse.quote(bucket) + "/" + urllib.parse.quote(path)


def pack() -> None:
    entries = []
    for line in sys.stdin.read().splitlines():
        if not line:
            continue
        cols = line.split("\t")
        if len(cols) != 4:
            fail("一覧の形式が正しくありません")
        bucket, path, mimetype, size = cols
        check_path(bucket, path)
        entries.append({"bucket": bucket, "path": path, "mimetype": mimetype or "application/octet-stream",
                        "size": int(size) if size else None})
    with tarfile.open(fileobj=sys.stdout.buffer, mode="w|", format=tarfile.PAX_FORMAT) as tar:
        # 一覧を先頭に置く（戻すときに、全部そろっているかを確かめるため）
        manifest = json.dumps({"version": 1, "files": entries}, ensure_ascii=False, indent=1).encode()
        add(tar, MANIFEST, manifest)
        for e in entries:
            data = request("GET", "object/authenticated/" + quote(e["bucket"], e["path"]))
            if e["size"] is not None and len(data) != e["size"]:
                fail(f"大きさが一覧と違います: {e['bucket']}/{e['path']}")
            add(tar, f"files/{e['bucket']}/{e['path']}", data)
    print(f"画像 {len(entries)} 件をまとめました", file=sys.stderr)


def add(tar: tarfile.TarFile, name: str, data: bytes) -> None:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o600
    tar.addfile(info, io.BytesIO(data))


def unpack() -> None:
    restored = 0
    manifest = None
    with tarfile.open(fileobj=sys.stdin.buffer, mode="r|") as tar:
        for member in tar:
            if not member.isfile():
                fail(f"想定外の中身です: {member.name}")
            data = tar.extractfile(member).read()  # type: ignore[union-attr]
            if member.name == MANIFEST:
                manifest = {(e["bucket"], e["path"]): e for e in json.loads(data)["files"]}
                continue
            if manifest is None:
                fail("一覧（manifest.json）が先頭にありません")
            prefix, _, rest = member.name.partition("/")
            bucket, _, path = rest.partition("/")
            check_path(bucket, path)
            entry = manifest.pop((bucket, path), None)
            if prefix != "files" or entry is None:
                fail(f"一覧にない画像です: {member.name}")
            if entry["size"] is not None and len(data) != entry["size"]:
                fail(f"大きさが一覧と違います: {bucket}/{path}")
            # 同じパスがあれば上書きする（パスは uuid で、同じパスの画像は同じもの。やり直しても重複しない）
            request("POST", "object/" + quote(bucket, path), data, {"Content-Type": entry["mimetype"], "x-upsert": "true"})
            restored += 1
    if manifest is None:
        fail("一覧（manifest.json）がありません")
    if manifest:
        fail(f"バックアップに入っていない画像があります: {len(manifest)} 件")
    print(f"画像 {restored} 件を戻しました", file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:] == ["pack"]:
        pack()
    elif sys.argv[1:] == ["unpack"]:
        unpack()
    else:
        fail("使い方: storage-archive.py pack|unpack")
