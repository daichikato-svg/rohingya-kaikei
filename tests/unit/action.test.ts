import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Viewer } from "@/lib/auth";

const mocks = vi.hoisted(() => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), revalidatePath: vi.fn(), after: vi.fn(), rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh, loginExpired: async () => ({ ok: false, error: "ログインが切れています。ログインし直してください", loginUrl: "/login?next=%2Fexpenses" }) }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
const { authorize, checkViewer, defineAction, FORBIDDEN_MESSAGE, isAuthFailure, LOGIN_EXPIRED_MESSAGE, NEED_MFA_MESSAGE, rpc, UserError } = await import("@/lib/action");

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

describe("本人確認・権限・MFA の確認", () => {
  it.each([[null], ["blocked"]])("ログインしていない・止められた人（%s）は、どの段階でもログインし直しを求める", async (v) => {
    mocks.getViewer.mockResolvedValue(v);
    for (const level of ["member", "treasurer", "admin"] as const) {
      expect(await checkViewer(level)).toBe("login");
      const r = await authorize(level);
      expect(r).toEqual({ ok: false, error: LOGIN_EXPIRED_MESSAGE, loginUrl: "/login?next=%2Fexpenses" });
      expect(isAuthFailure(r)).toBe(true);
    }
    expect(mocks.isMfaFresh).not.toHaveBeenCalled();
  });
  it.each([["treasurer", "member"], ["admin", "member"], ["admin", "treasurer"]] as const)("%s の確認を %s が受けると、MFA を見る前に権限なしを返す", async (level, role) => {
    mocks.getViewer.mockResolvedValue(viewer(role, false));
    expect(await checkViewer(level)).toBe("forbidden");
    expect(await authorize(level)).toEqual({ ok: false, error: FORBIDDEN_MESSAGE });
    expect(mocks.isMfaFresh).not.toHaveBeenCalled();
  });
  it.each(["treasurer", "admin"] as const)("%s の確認で aal1 のときは、認証コードを求める", async (level) => {
    mocks.getViewer.mockResolvedValue(viewer("admin", false));
    expect(await checkViewer(level)).toBe("mfa");
    expect(await authorize(level)).toEqual({ ok: false, needMfa: true, error: NEED_MFA_MESSAGE });
  });
  it.each(["treasurer", "admin"] as const)("%s の確認で MFA から30分たったときは、認証コードを求める", async (level) => {
    mocks.getViewer.mockResolvedValue(viewer("admin"));
    mocks.isMfaFresh.mockResolvedValue(false);
    expect(await checkViewer(level)).toBe("mfa");
    expect(await authorize(level)).toEqual({ ok: false, needMfa: true, error: NEED_MFA_MESSAGE });
  });
  it("member の確認は、権限も MFA も見ない", async () => {
    const v = viewer("member", false);
    mocks.getViewer.mockResolvedValue(v);
    expect(await checkViewer("member")).toBe(v);
    expect(await authorize("member")).toBe(v);
    expect(mocks.isMfaFresh).not.toHaveBeenCalled();
  });
  it.each([["member", "member"], ["treasurer", "treasurer"], ["treasurer", "admin"], ["admin", "admin"]] as const)("%s の確認を %s が通ると会員を返す", async (level, role) => {
    const v = viewer(role);
    mocks.getViewer.mockResolvedValue(v);
    const r = await authorize(level);
    expect(r).toBe(v);
    expect(isAuthFailure(r)).toBe(false);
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
