import { beforeEach, expect, it, vi } from "vitest";
import { removeByBucket } from "@/lib/files";

const remove = vi.fn();
const from = vi.fn(() => ({ remove }));
const storage = { from };
const targets = [
  { bucket: "receipts", path: "a/1.jpg" },
  { bucket: "manual", path: "b/1.jpg" },
  { bucket: "receipts", path: "a/2.jpg" },
];

beforeEach(() => {
  vi.clearAllMocks();
  remove.mockResolvedValue({ error: null });
});

it("バケットごとにまとめて消し、バケットごとの戻り値を数える", async () => {
  const after = vi.fn(async (paths: string[]) => paths.length * 10);
  const r = await removeByBucket(storage, targets, after);
  expect(r).toEqual({ count: 30, failed: false });
  expect(from.mock.calls).toEqual([["receipts"], ["manual"]]);
  expect(remove.mock.calls).toEqual([[["a/1.jpg", "a/2.jpg"]], [["b/1.jpg"]]]);
  expect(after.mock.calls).toEqual([[["a/1.jpg", "a/2.jpg"]], [["b/1.jpg"]]]);
});

it("削除に失敗したらそこで止め、それまでの件数を返す", async () => {
  remove.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error("x") });
  const after = vi.fn((paths: string[]) => paths.length);
  const r = await removeByBucket(storage, targets, after);
  expect(r).toEqual({ count: 2, failed: true });
  expect(after).toHaveBeenCalledTimes(1);
});

it("最初のバケットで失敗したら件数は0で、後の処理は呼ばない", async () => {
  remove.mockResolvedValue({ error: new Error("x") });
  const after = vi.fn(() => 1);
  expect(await removeByBucket(storage, targets, after)).toEqual({ count: 0, failed: true });
  expect(after).not.toHaveBeenCalled();
  expect(from).toHaveBeenCalledTimes(1);
});
