# 画像のバックアップの置き場所（Backblaze B2 の S3 互換 API）を読み書きする関数。backup-files.sh と restore-files.sh が読み込む。
# - B2_KEY_ID・B2_APPLICATION_KEY・B2_BUCKET・B2_ENDPOINT（例: https://s3.us-west-004.backblazeb2.com）を使う。aws cli が必要
# - テストでは BACKUP_FILES_DIR にフォルダーを指定すると、B2 の代わりにそのフォルダーを使う
# - オブジェクト名は files/<バケット>/<Storage のパス>.age
remote_setup() {
  if [ -n "${BACKUP_FILES_DIR:-}" ]; then
    remote_mode=dir
    mkdir -p "$BACKUP_FILES_DIR/files"
    return 0
  fi
  local set=0 v
  for v in B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET B2_ENDPOINT; do [ -n "${!v:-}" ] && set=$((set + 1)); done
  if [ "$set" = 0 ]; then return 1; fi
  if [ "$set" != 4 ]; then echo "B2_KEY_ID・B2_APPLICATION_KEY・B2_BUCKET・B2_ENDPOINT の一部だけが設定されています" >&2; exit 1; fi
  remote_mode=b2
  export AWS_ACCESS_KEY_ID=$B2_KEY_ID AWS_SECRET_ACCESS_KEY=$B2_APPLICATION_KEY
  # B2 のリージョンはエンドポイントの名前に入っている（s3.<リージョン>.backblazeb2.com）
  region=$(printf '%s' "$B2_ENDPOINT" | sed -nE 's#^https://s3\.([a-z0-9-]+)\.backblazeb2\.com/?$#\1#p')
  export AWS_DEFAULT_REGION=${region:-us-east-1}
}

# 置いてある画像の一覧（<バケット>/<パス>。末尾の .age は外す）。一覧を取れなければ失敗で止まる
remote_list() {
  local keys
  if [ "$remote_mode" = dir ]; then
    keys=$(cd "$BACKUP_FILES_DIR/files" && find . -type f -name '*.age' | sed 's#^\./#files/#')
  else
    # aws s3 ls は空のときに失敗で終わるので、s3api を使う（ページ送りは aws cli が行う。空なら None と出る）
    keys=$(aws s3api list-objects-v2 --bucket "$B2_BUCKET" --prefix files/ --endpoint-url "$B2_ENDPOINT" --query 'Contents[].Key' --output text)
  fi
  printf '%s\n' "$keys" | tr '\t' '\n' | grep -v '^None$' | grep '^files/' | sed 's#^files/##; s#\.age$##' | sort || true
}

# remote_put <bucket/path> <暗号化したファイル>
remote_put() {
  if [ "$remote_mode" = dir ]; then
    mkdir -p "$(dirname "$BACKUP_FILES_DIR/files/$1.age")"
    cp "$2" "$BACKUP_FILES_DIR/files/$1.age"
  else
    aws s3 cp "$2" "s3://$B2_BUCKET/files/$1.age" --endpoint-url "$B2_ENDPOINT" --only-show-errors
  fi
}

# remote_get <bucket/path> <保存先>（暗号化されたまま取り出す）
remote_get() {
  if [ "$remote_mode" = dir ]; then
    cp "$BACKUP_FILES_DIR/files/$1.age" "$2"
  else
    aws s3 cp "s3://$B2_BUCKET/files/$1.age" "$2" --endpoint-url "$B2_ENDPOINT" --only-show-errors
  fi
}
