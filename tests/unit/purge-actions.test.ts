import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getViewer: vi.fn(), isMfaFresh: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ remove: mocks.remove }) } }) }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { archiveImages, purgeImages, purgeUnregisteredFiles } = await import("@/app/(treasury)/treasury/settings/actions");

const targets = [
  { bucket: "receipts", path: "a/1.jpg" },
  { bucket: "receipts", path: "a/2.jpg" },
  { bucket: "manual", path: "b/1.jpg" },
];
/** DB関数の名前ごとに返す値を決める */
const rpcReturns = (values: Record<string, unknown>) =>
  mocks.rpc.mockImplementation(async (name: string) => ({ data: values[name] ?? null, error: null }));
const rpcCalls = (name: string) => mocks.rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getViewer.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222", isTreasurer: true, isAdmin: true, aal2: true });
  mocks.isMfaFresh.mockResolvedValue(true);
  mocks.remove.mockResolvedValue({ error: null });
});

it("画像の削除：バケットごとに mark_images_purged の戻り値を数える", async () => {
  rpcReturns({ list_expired_images: targets, mark_images_purged: 2 });
  const r = await purgeImages(new FormData());
  expect(r).toMatchObject({ ok: true, message: "4枚の画像を削除しました" });
  expect(rpcCalls("mark_images_purged")).toEqual([{ p_paths: ["a/1.jpg", "a/2.jpg"] }, { p_paths: ["b/1.jpg"] }]);
});

it("画像の削除：削除に失敗したら止めて文言を出す", async () => {
  rpcReturns({ list_expired_images: targets, mark_images_purged: 2 });
  mocks.remove.mockResolvedValueOnce({ error: new Error("x") });
  const r = await purgeImages(new FormData());
  expect(r).toMatchObject({ ok: false, error: "一部の画像を削除できませんでした。もう一度お試しください" });
  expect(rpcCalls("mark_images_purged")).toEqual([]);
});

it("古い画像を外す：対象を DB で判定し直し、バケットごとに Storage から消してから mark_images_archived の戻り値を数える", async () => {
  rpcReturns({ list_archivable_images: targets, mark_images_archived: 2 });
  const r = await archiveImages(new FormData());
  expect(r).toMatchObject({ ok: true, message: "4枚の画像を保存先から外しました" });
  expect(mocks.remove.mock.calls).toEqual([[["a/1.jpg", "a/2.jpg"]], [["b/1.jpg"]]]);
  expect(rpcCalls("mark_images_archived")).toEqual([{ p_paths: ["a/1.jpg", "a/2.jpg"] }, { p_paths: ["b/1.jpg"] }]);
  expect(rpcCalls("mark_images_purged")).toEqual([]);
});

it("古い画像を外す：Storage から消せなければ印を付けずに止めて文言を出す", async () => {
  rpcReturns({ list_archivable_images: targets, mark_images_archived: 2 });
  mocks.remove.mockResolvedValueOnce({ error: new Error("x") });
  const r = await archiveImages(new FormData());
  expect(r).toMatchObject({ ok: false, error: "一部の画像を保存先から外せませんでした。もう一度お試しください" });
  expect(rpcCalls("mark_images_archived")).toEqual([]);
});

it("古い画像を外す：対象がなければ何もしない", async () => {
  rpcReturns({ list_archivable_images: [] });
  const r = await archiveImages(new FormData());
  expect(r).toMatchObject({ ok: false, error: "対象の画像はありません" });
  expect(mocks.remove).not.toHaveBeenCalled();
});

it("古い画像を外す：管理者でなければ DB を呼ばない", async () => {
  mocks.getViewer.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222", isTreasurer: true, isAdmin: false, aal2: true });
  const r = await archiveImages(new FormData());
  expect(r).toMatchObject({ ok: false });
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
});

it("登録されていないファイルの削除：消した件数を記録する", async () => {
  rpcReturns({ list_unregistered_files: targets });
  const r = await purgeUnregisteredFiles(new FormData());
  expect(r).toMatchObject({ ok: true, message: "3件のファイルを削除しました" });
  expect(rpcCalls("log_unregistered_files_purged")).toEqual([{ p_count: 3 }]);
});

it("登録されていないファイルの削除：失敗したら途中までの件数を記録してから文言を出す", async () => {
  rpcReturns({ list_unregistered_files: targets });
  mocks.remove.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error("x") });
  const r = await purgeUnregisteredFiles(new FormData());
  expect(r).toMatchObject({ ok: false, error: "一部のファイルを削除できませんでした。もう一度お試しください" });
  expect(rpcCalls("log_unregistered_files_purged")).toEqual([{ p_count: 2 }]);
});
