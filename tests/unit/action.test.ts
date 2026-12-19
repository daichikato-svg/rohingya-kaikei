import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Viewer } from "@/lib/auth";

const mocks = vi.hoisted(() => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), revalidatePath: vi.fn(), after: vi.fn(), rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh, loginExpired: async () => ({ ok: false, error: "ログインが切れています。ログインし直してください", loginUrl: "/login?next=%2Fexpenses" }) }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
const { defineAction, rpc, UserError } = await import("@/lib/action");

const viewer = (role: Viewer["role"], aal2 = true): Viewer => ({ id: "u1", name: "架空", role, isTreasurer: role !== "member", isAdmin: role === "admin", aal2, hasTotp: true });
const form = (values: Record<string, string | string[]> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const schema = z.object({ name: z.string("必須です").min(1, "名前を入力してください") });
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isMfaFresh.mockResolvedValue(true);
});

describe("Server Action の共通処理", () => {
  const run = vi.fn();
  it.each([[null], ["blocked"]])("ログインしていない・止められた人（%s）は実行できない", async (v) => {
    mocks.getViewer.mockResolvedValue(v);
    expect(await defineAction("member", schema, run)(form({ name: "a" }))).toMatchObject({ ok: false, error: "ログインが切れています。ログインし直してください", loginUrl: "/login?next=%2Fexpenses" });
    expect(run).not.toHaveBeenCalled();
  });
  it.each([["treasurer", "member"], ["admin", "member"], ["admin", "treasurer"]] as const)("%s の操作を %s が呼ぶと拒否する", async (level, role) => {
    mocks.getViewer.mockResolvedValue(viewer(role));
    expect(await defineAction(level, schema, run)(form({ name: "a" }))).toMatchObject({ ok: false, error: "この操作をする権限がありません" });
    expect(run).not.toHaveBeenCalled();
  });
  it("MFA を通していない、または30分たったときは、入力を見る前にコードを求める", async () => {
    mocks.getViewer.mockResolvedValue(viewer("treasurer", false));
    expect(await defineAction("treasurer", schema, run)(form())).toMatchObject({ ok: false, needMfa: true });
    mocks.getViewer.mockResolvedValue(viewer("treasurer"));
    mocks.isMfaFresh.mockResolvedValue(false);
    expect(await defineAction("treasurer", schema, run)(form())).toMatchObject({ ok: false, needMfa: true });
    expect(run).not.toHaveBeenCalled();
  });
  it("入力エラーは項目ごとに返す", async () => {
    mocks.getViewer.mockResolvedValue(viewer("member"));
    expect(await defineAction("member", schema, run)(form({ name: "" }))).toEqual({ ok: false, error: "入力内容を確認してください", fields: { name: "名前を入力してください" } });
  });
  it("成功すると画面を更新し、応答の後にメールを送る。余分な項目は渡さない", async () => {
    mocks.getViewer.mockResolvedValue(viewer("member"));
    const users = z.object({ name: z.string(), users: z.array(z.string()) });
    const handler = vi.fn().mockResolvedValue({ message: "保存しました" });
    expect(await defineAction("member", users, handler)(form({ name: "a", "users[]": ["1", "2"], role: "admin", $ACTION_ID: "x" }))).toEqual({ ok: true, message: "保存しました" });
    expect(handler.mock.calls[0][0]).toEqual({ name: "a", users: ["1", "2"] });
    expect(mocks.revalidatePath).toHaveBeenCalledOnce();
    expect(mocks.after).toHaveBeenCalledOnce();
  });
  it("想定外のエラーの中身は、画面にもログにも出さない", async () => {
    mocks.getViewer.mockResolvedValue(viewer("member"));
    const result = await defineAction("member", schema, async () => { throw new Error("口座 1234567"); })(form({ name: "a" }));
    expect(JSON.stringify([result, log.mock.calls])).not.toContain("1234567");
    expect(result).toMatchObject({ ok: false });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("DB関数のエラー", () => {
  it("利用者向けの文だけをそのまま見せる", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "理由を入力してください" } });
    await expect(rpc("log_login")).rejects.toThrow(new UserError("理由を入力してください"));
  });
  it.each([["42501", /権限がありません/], ["23505", /処理に失敗しました/]])("%s の詳細は隠す", async (code, expected) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code, message: "secret detail 1234567" } });
    await expect(rpc("log_login")).rejects.toThrow(expected);
    expect(JSON.stringify(log.mock.calls)).not.toContain("1234567");
  });
});
