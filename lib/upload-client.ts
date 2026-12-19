import { completeUpload, requestUpload } from "@/app/files/actions";
import { NETWORK_ERROR, ShownError } from "@/lib/shown-error";

export const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf";
const MAX_BYTES = 5 * 1024 * 1024;
/** PDF は縮小できないので、画像より小さい上限にする（サーバーでも確かめる） */
const MAX_PDF_BYTES = 2 * 1024 * 1024;
/** 領収書の文字が読める範囲で小さくする。保存容量（Supabase の無料枠）を長くもたせるため */
const TARGET_BYTES = 200 * 1024;
const MAX_SIDE = 1280;
const QUALITIES = [0.8, 0.7, 0.6, 0.5, 0.4];

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));

/** WebP で書き出す。WebP を書き出せないブラウザ（PNG が返ってくる）では JPEG にする */
async function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  const webp = await toBlob(canvas, "image/webp", quality);
  if (webp?.type === "image/webp") return webp;
  return toBlob(canvas, "image/jpeg", quality);
}

/** 白黒にする。色の情報を捨てると、同じ画質でも容量が小さくなる（領収書・振込の画面は白黒で読める） */
function grayscale(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const image = ctx.getImageData(0, 0, width, height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  ctx.putImageData(image, 0, 0);
}

/** HEIC は iPhone・Mac なら自分で開ける。開けない端末（Windows・Android など）でだけ、変換用の大きな部品を読み込む */
async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    try {
      const { heicTo, isHeic } = await import("heic-to/csp");
      if (await isHeic(file)) return await heicTo({ blob: file, type: "bitmap" });
    } catch {
      // 下のエラーにまとめる
    }
    throw new ShownError("この画像は読み込めません。JPEG か PNG で保存し直してください");
  }
}

/** 長辺1280px・白黒・200KB以下を目安に縮小し、WebP（書き出せなければ JPEG）に変換する */
async function prepare(file: File): Promise<Blob> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) throw new ShownError("PDF は1つ2MBまでです。大きいときは、写真で撮って添付してください");
    return file;
  }
  const bitmap = await decode(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  grayscale(ctx, canvas.width, canvas.height);
  let blob: Blob | null = null;
  for (const q of QUALITIES) {
    blob = await encode(canvas, q);
    if (blob && blob.size <= TARGET_BYTES) break;
  }
  if (!blob) throw new ShownError("画像を変換できませんでした");
  return blob;
}

export type UploadKind = "receipt" | "proof" | "manual";

/** 会計担当者の認証コードの入力が必要（30分操作がなかったときなど）。入力後にやり直せる */
export class MfaRequiredError extends ShownError {
  constructor(message: string) {
    super(message);
    this.name = "MfaRequiredError";
  }
}
const toError = (r: { error: string; needMfa?: boolean }) => (r.needMfa ? new MfaRequiredError(r.error) : new ShownError(r.error));

/** 通信そのものに失敗したとき（圏外など）は、ブラウザの英語の文の代わりに日本語の案内にする */
async function online<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    throw new ShownError(NETWORK_ERROR);
  }
}

/** 縮小 → サーバーで権限確認と署名付きURLの発行 → 保存 → サーバーで中身の検証と登録。経費の領収書は登録したものを返す */
export async function uploadFile(kind: UploadKind, targetId: string, file: File): Promise<{ id: string; name: string } | undefined> {
  const body = await prepare(file);
  if (body.size > MAX_BYTES) throw new ShownError("ファイルは1つ5MBまでです");
  const ticket = await online(() => requestUpload({ kind, targetId, type: body.type as "image/jpeg", size: body.size }));
  if (!ticket.ok) throw toError(ticket);
  const res = await online(() => fetch(ticket.url, { method: "PUT", headers: { "content-type": body.type }, body }));
  if (!res.ok) throw new ShownError("アップロードに失敗しました。もう一度お試しください");
  const done = await online(() => completeUpload({ kind, targetId, path: ticket.path, name: file.name }));
  if (!done.ok) throw toError(done);
  return done.receipt;
}
