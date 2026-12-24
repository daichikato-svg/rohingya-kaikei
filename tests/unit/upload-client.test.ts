import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requestUpload: vi.fn(), completeUpload: vi.fn(), isHeic: vi.fn(), heicTo: vi.fn(), bitmap: vi.fn(), draw: vi.fn(), sizes: [] as number[], qualities: [] as number[], fetch: vi.fn(), webp: true, pixels: new Uint8ClampedArray(0), put: vi.fn() }));
vi.mock("@/app/files/actions", () => ({ requestUpload: mocks.requestUpload, completeUpload: mocks.completeUpload }));
vi.mock("heic-to/csp", () => ({ isHeic: mocks.isHeic, heicTo: mocks.heicTo }));
const { uploadFile } = await import("@/lib/upload-client");

const bitmap = (width: number, height: number) => ({ width, height, close: vi.fn() });
const image = (type = "image/png") => new File(["x"], "写真.png", { type });
let canvas: { width: number; height: number };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sizes = [1000];
  mocks.qualities = [];
  mocks.webp = true;
  mocks.pixels = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]);
  mocks.requestUpload.mockResolvedValue({ ok: true, url: "http://storage/put", path: "p" });
  mocks.completeUpload.mockResolvedValue({ ok: true });
  mocks.bitmap.mockResolvedValue(bitmap(4000, 3000));
  mocks.fetch.mockResolvedValue({ ok: true });
  vi.stubGlobal("createImageBitmap", mocks.bitmap);
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubGlobal("document", {
    createElement: () => (canvas = {
      width: 0, height: 0,
      getContext: () => ({ fillRect: vi.fn(), drawImage: mocks.draw, getImageData: () => ({ data: mocks.pixels }), putImageData: mocks.put }),
      toBlob: (cb: (b: Blob) => void, type: string, q: number) => {
        // WebP を書き出せないブラウザ（Safari など）は PNG を返す
        if (type === "image/webp" && !mocks.webp) return cb(new Blob([new Uint8Array(1)], { type: "image/png" }));
        mocks.qualities.push(q);
        cb(new Blob([new Uint8Array(mocks.sizes.length > 1 ? mocks.sizes.shift()! : mocks.sizes[0])], { type }));
      },
    } as never),
  });
});

it("長辺1280pxに縮めて白黒にし、WebP にして送る", async () => {
  await uploadFile("receipt", "r1", image());
  expect([canvas.width, canvas.height]).toEqual([1280, 960]);
  // 赤 (255,0,0) と青 (0,0,255) は、明るさだけの灰色になる
  expect([...mocks.pixels]).toEqual([76, 76, 76, 255, 29, 29, 29, 255]);
  expect(mocks.put).toHaveBeenCalled();
  expect(mocks.requestUpload).toHaveBeenCalledWith({ kind: "receipt", targetId: "r1", type: "image/webp", size: 1000 });
  expect(mocks.completeUpload).toHaveBeenCalledWith({ kind: "receipt", targetId: "r1", path: "p", name: "写真.png" });
});
it("小さい画像は拡大しない", async () => {
  mocks.bitmap.mockResolvedValue(bitmap(300, 200));
  await uploadFile("receipt", "r1", image());
  expect([canvas.width, canvas.height]).toEqual([300, 200]);
});
it("WebP を書き出せないブラウザでは JPEG にする", async () => {
  mocks.webp = false;
  await uploadFile("receipt", "r1", image());
  expect(mocks.requestUpload).toHaveBeenCalledWith(expect.objectContaining({ type: "image/jpeg" }));
});
it("200KBに収まるまで画質を下げる", async () => {
  mocks.sizes = [400_000, 300_000, 250_000, 150_000];
  await uploadFile("receipt", "r1", image());
  expect(mocks.qualities).toEqual([0.8, 0.7, 0.6, 0.5]);
});
it("PDF はそのまま送り、2MBを超えたら送らない", async () => {
  await uploadFile("manual", "m1", new File([new Uint8Array(10)], "a.pdf", { type: "application/pdf" }));
  expect(mocks.bitmap).not.toHaveBeenCalled();
  mocks.requestUpload.mockClear();
  await expect(uploadFile("manual", "m1", new File([new Uint8Array(2 * 1024 * 1024 + 1)], "a.pdf", { type: "application/pdf" }))).rejects.toThrow("PDF は1つ2MBまで");
  expect(mocks.requestUpload).not.toHaveBeenCalled();
});
it("端末で開けない HEIC は変換する。ほかの壊れた画像は断る", async () => {
  mocks.bitmap.mockRejectedValue(new Error("decode"));
  mocks.isHeic.mockResolvedValue(true);
  mocks.heicTo.mockResolvedValue(bitmap(800, 600));
  await uploadFile("receipt", "r1", image("image/heic"));
  expect([canvas.width, canvas.height]).toEqual([800, 600]);
  mocks.isHeic.mockResolvedValue(false);
  await expect(uploadFile("receipt", "r1", image())).rejects.toThrow("この画像は読み込めません");
});
it("許可されない・保存に失敗・検証で拒否のときは、理由を伝える", async () => {
  mocks.completeUpload.mockResolvedValue({ ok: false, error: "形式が違います" });
  await expect(uploadFile("receipt", "r1", image())).rejects.toThrow("形式が違います");
  mocks.fetch.mockResolvedValue({ ok: false });
  await expect(uploadFile("receipt", "r1", image())).rejects.toThrow("アップロードに失敗しました");
  mocks.requestUpload.mockResolvedValue({ ok: false, error: "5枚までです" });
  await expect(uploadFile("receipt", "r1", image())).rejects.toThrow("5枚までです");
});
it("認証コードが必要なときは、入力欄を開けるように専用のエラーにする", async () => {
  const { MfaRequiredError } = await import("@/lib/upload-client");
  mocks.requestUpload.mockResolvedValueOnce({ ok: false, needMfa: true, error: "認証コードを入力してください" });
  await expect(uploadFile("manual", "t1", image())).rejects.toBeInstanceOf(MfaRequiredError);
  expect(mocks.fetch).not.toHaveBeenCalled();
  mocks.requestUpload.mockResolvedValueOnce({ ok: false, error: "保存先が正しくありません" });
  const err = await uploadFile("manual", "t1", image()).catch((e: unknown) => e);
  expect(err).not.toBeInstanceOf(MfaRequiredError);
  expect((err as Error).message).toBe("保存先が正しくありません");
});
it("圏外などで通信に失敗したら、ブラウザの英語の文ではなく日本語の案内で断る", async () => {
  const { NETWORK_ERROR, ShownError } = await import("@/lib/shown-error");
  mocks.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
  const failed = uploadFile("receipt", "r1", image());
  await expect(failed).rejects.toThrow(NETWORK_ERROR);
  await expect(failed).rejects.toBeInstanceOf(ShownError);
  mocks.fetch.mockResolvedValue({ ok: true });
  mocks.requestUpload.mockRejectedValue(new TypeError("Load failed"));
  await expect(uploadFile("receipt", "r1", image())).rejects.toThrow(NETWORK_ERROR);
  expect(mocks.completeUpload).not.toHaveBeenCalled();
});
