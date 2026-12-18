import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), rpc: vi.fn(), remove: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: mocks.rpc, storage: { from: () => ({ remove: mocks.remove, download: mocks.download }) } }),
}));
const { completeUpload } = await import("@/app/files/actions");

const targetId = "11111111-1111-4111-8111-111111111111";
const path = `${targetId}/22222222-2222-4222-8222-222222222222.jpg`;
const treasurer = { id: "33333333-3333-4333-8333-333333333333", isTreasurer: true, aal2: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getViewer.mockResolvedValue(treasurer);
  mocks.isMfaFresh.mockResolvedValue(false);
  mocks.rpc.mockResolvedValue({ data: false, error: null });
  mocks.remove.mockResolvedValue({ error: null });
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
