import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), rpc: vi.fn(), remove: vi.fn(), download: vi.fn(), signedUpload: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: mocks.rpc, storage: { from: () => ({ remove: mocks.remove, download: mocks.download, createSignedUploadUrl: mocks.signedUpload }) } }),
}));
const { completeUpload, requestUpload } = await import("@/app/files/actions");

const targetId = "11111111-1111-4111-8111-111111111111";
const path = `${targetId}/22222222-2222-4222-8222-222222222222.jpg`;
const treasurer = { id: "33333333-3333-4333-8333-333333333333", isTreasurer: true, aal2: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getViewer.mockResolvedValue(treasurer);
  mocks.isMfaFresh.mockResolvedValue(false);
  mocks.rpc.mockResolvedValue({ data: false, error: null });
  mocks.remove.mockResolvedValue({ error: null });
  mocks.signedUpload.mockResolvedValue({ data: { signedUrl: "https://example.test/upload" }, error: null });
});

it("登録の前に認証コードを求められたら、登録されていないファイルを消して入力欄を出す", async () => {
  const r = await completeUpload({ kind: "manual", targetId, path, name: "a.jpg" });
  expect(r).toMatchObject({ ok: false, needMfa: true });
  expect(mocks.rpc).toHaveBeenCalledWith("is_registered_file", { p_kind: "manual", p_path: path });
  expect(mocks.remove).toHaveBeenCalledWith([path]);
  expect(mocks.download).not.toHaveBeenCalled();
});

it("登録済みのファイルは消さない", async () => {
  mocks.rpc.mockResolvedValue({ data: true, error: null });
  expect(await completeUpload({ kind: "manual", targetId, path, name: "a.jpg" })).toMatchObject({ needMfa: true });
  expect(mocks.remove).not.toHaveBeenCalled();
});

it("保存先が対象のフォルダでなければ、何も消さない", async () => {
  const other = `44444444-4444-4444-8444-444444444444/22222222-2222-4222-8222-222222222222.jpg`;
  expect(await completeUpload({ kind: "manual", targetId, path: other, name: "a.jpg" })).toMatchObject({ needMfa: true });
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
});

it("消すのに失敗しても、入力欄は出す", async () => {
  mocks.rpc.mockRejectedValue(new Error("network"));
  expect(await completeUpload({ kind: "manual", targetId, path, name: "a.jpg" })).toMatchObject({ ok: false, needMfa: true });
});

it("会計担当者でなければ、何も消さずに断る", async () => {
  mocks.getViewer.mockResolvedValue({ ...treasurer, isTreasurer: false });
  const r = await completeUpload({ kind: "manual", targetId, path, name: "a.jpg" });
  expect(r).toEqual({ ok: false, error: "会計担当者だけが添付できます" });
  expect(mocks.remove).not.toHaveBeenCalled();
});

const member = { id: "55555555-5555-4555-8555-555555555555", isTreasurer: false, aal2: false };

it("アップロード用URLは、権限を確かめてから回数を数えて発行する", async () => {
  mocks.getViewer.mockResolvedValue(member);
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  const r = await requestUpload({ kind: "receipt", targetId, type: "image/jpeg", size: 1000 });
  expect(r).toMatchObject({ ok: true, url: "https://example.test/upload" });
  expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["can_add_receipt", "note_upload_request"]);
  expect(mocks.rpc).toHaveBeenLastCalledWith("note_upload_request", { p_actor: member.id });
});

it("回数の上限を超えたら、URLを発行せずに案内を返す", async () => {
  mocks.getViewer.mockResolvedValue(member);
  const limit = "操作の回数が多すぎます。しばらく待ってからやり直してください";
  mocks.rpc.mockImplementation(async (name: string) => (name === "note_upload_request" ? { error: { code: "P0001", message: limit } } : { error: null }));
  expect(await requestUpload({ kind: "receipt", targetId, type: "image/jpeg", size: 1000 })).toEqual({ ok: false, error: limit });
  expect(mocks.signedUpload).not.toHaveBeenCalled();
});

it("権限がなければ、回数を数えずに断る", async () => {
  mocks.getViewer.mockResolvedValue(member);
  mocks.rpc.mockImplementation(async (name: string) => (name === "can_add_receipt" ? { error: { code: "P0001", message: "この申請には添付できません" } } : { error: null }));
  expect(await requestUpload({ kind: "receipt", targetId, type: "image/jpeg", size: 1000 })).toEqual({ ok: false, error: "この申請には添付できません" });
  expect(mocks.rpc).not.toHaveBeenCalledWith("note_upload_request", expect.anything());
});

it("PDF は2MBを超えたら、URLを発行せずに断る", async () => {
  mocks.getViewer.mockResolvedValue(member);
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  const r = await requestUpload({ kind: "receipt", targetId, type: "application/pdf", size: 2 * 1024 * 1024 + 1 });
  expect(r).toEqual({ ok: false, error: "PDF は1つ2MBまでです。大きいときは、写真で撮って添付してください" });
  expect(mocks.signedUpload).not.toHaveBeenCalled();
  expect(await requestUpload({ kind: "receipt", targetId, type: "image/webp", size: 2 * 1024 * 1024 + 1 })).toMatchObject({ ok: true });
});

it("保存された PDF が2MBを超えていたら、登録せずに消す", async () => {
  mocks.isMfaFresh.mockResolvedValue(true);
  const pdfPath = `${targetId}/22222222-2222-4222-8222-222222222222.pdf`;
  const big = new Uint8Array(2 * 1024 * 1024 + 1);
  big.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  mocks.download.mockResolvedValue({ data: new Blob([big]), error: null });
  const r = await completeUpload({ kind: "manual", targetId, path: pdfPath, name: "a.pdf" });
  expect(r).toEqual({ ok: false, error: "PDF は1つ2MBまでです。大きいときは、写真で撮って添付してください" });
  expect(mocks.rpc).not.toHaveBeenCalledWith("register_manual_receipt", expect.anything());
  expect(mocks.remove).toHaveBeenCalledWith([pdfPath]);
});
