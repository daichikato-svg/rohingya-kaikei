import { expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { maybe } = await import("@/lib/queries");

it("1行の読み込み：行がなければ null、失敗は「見つからない」と取り違えずに例外にする", () => {
  expect(maybe({ data: { id: "a" }, error: null })).toEqual({ id: "a" });
  expect(maybe({ data: null, error: null })).toBeNull();
  expect(() => maybe({ data: null, error: { code: "57014" } })).toThrow("query failed: 57014");
  // 行が返っていても、エラーがあれば信用しない
  expect(() => maybe({ data: { id: "a" }, error: { code: "PGRST116" } })).toThrow("query failed");
});
