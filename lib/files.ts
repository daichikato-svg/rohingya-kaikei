import "server-only";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** PDF は端末で縮小できないので、画像より小さい上限にする */
export const MAX_PDF_BYTES = 2 * 1024 * 1024;
export const PDF_TOO_LARGE = "PDF は1つ2MBまでです。大きいときは、写真で撮って添付してください";
export const FILE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" } as const;
export type FileType = keyof typeof FILE_TYPES;

/** 申告された形式を信用せず、ファイルの先頭バイトから形式を判定する */
export function sniffType(b: Uint8Array): FileType | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}

/** 表示用のファイル名。パスや制御文字などを取り除く（保存先には使わない） */
export function safeFileName(name: string, type: FileType) {
  const base = name
    .normalize("NFC")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_\-() ]/gu, "_")
    .trim()
    .slice(0, 80);
  return `${base || "file"}.${FILE_TYPES[type]}`;
}

type StorageRemover = { from(bucket: string): { remove(paths: string[]): Promise<{ error: unknown }> } };

/**
 * ファイルをバケットごとに分けて消す。バケットを1つ消し終えるたびに afterBucket を呼び、その戻り値を数える。
 * 削除に失敗したらそこで止め、それまでの件数と failed: true を返す（あとの処理は呼び出し側で決める）
 */
export async function removeByBucket(
  storage: StorageRemover,
  targets: { bucket: string; path: string }[],
  afterBucket: (paths: string[]) => Promise<number> | number,
): Promise<{ count: number; failed: boolean }> {
  let count = 0;
  for (const bucket of new Set(targets.map((t) => t.bucket))) {
    const paths = targets.filter((t) => t.bucket === bucket).map((t) => t.path);
    const { error } = await storage.from(bucket).remove(paths);
    if (error) return { count, failed: true };
    count += await afterBucket(paths);
  }
  return { count, failed: false };
}
