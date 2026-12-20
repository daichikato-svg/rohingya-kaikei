import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ adminRpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), loginExpired: vi.fn() }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.adminRpc }) }));

const { must, maybe, mustCount } = await import("@/lib/query-result");
const queries = await import("@/lib/queries");
const { logRpcFailure } = await import("@/lib/log");
const { adminRpc, UserError } = await import("@/lib/action");

const secret = "1234567 a@keio.jp";
const spy = () => vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => vi.restoreAllMocks());

describe("読み込み結果のエラー処理", () => {
  it("件数：失敗を「0件」と取り違えずに例外にする", () => {
    expect(mustCount({ count: 3, error: null })).toBe(3);
    expect(mustCount({ count: 0, error: null })).toBe(0);
    expect(mustCount({ count: null, error: null })).toBe(0);
    expect(() => mustCount({ count: null, error: { code: "57014" } })).toThrow("query failed: 57014");
    expect(() => mustCount({ count: 5, error: { code: "42501" } })).toThrow("query failed: 42501");
  });
  it("一覧・1行：失敗は例外にし、メッセージにはコードだけを入れる", () => {
    expect(must({ data: [1], error: null })).toEqual([1]);
    const fail = { data: null, error: { code: "42501", message: secret } };
    expect(() => must(fail)).toThrow("query failed: 42501");
    expect(() => maybe(fail)).toThrow(/^query failed: 42501$/);
  });
  it("lib/queries からも同じ関数を使える", () => {
    expect(queries.must).toBe(must);
    expect(queries.maybe).toBe(maybe);
    expect(queries.mustCount).toBe(mustCount);
  });
});

describe("DB 関数の失敗の記録", () => {
  it("関数名とコードだけを残す", () => {
    const s = spy();
    logRpcFailure("note_mfa_attempt", { code: "57014", message: secret } as { code: string });
    expect(s.mock.calls).toEqual([["rpc note_mfa_attempt failed: 57014"]]);
  });
});

describe("管理用クライアントで DB 関数を呼ぶ", () => {
  it("結果を返す", async () => {
    mocks.adminRpc.mockResolvedValue({ data: "old/path.jpg", error: null });
    const args = { p_actor: "u1", p_id: "i1", p_path: "u1/i1/a.jpg" };
    expect(await adminRpc("register_proof", args)).toBe("old/path.jpg");
    expect(mocks.adminRpc).toHaveBeenCalledWith("register_proof", args);
  });
  it("渡したクライアントを使う", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    await adminRpc("note_upload_request", { p_actor: "u1" }, { rpc } as never);
    expect(rpc).toHaveBeenCalledWith("note_upload_request", { p_actor: "u1" });
    expect(mocks.adminRpc).not.toHaveBeenCalled();
  });
  it("利用者向けの文（P0001）はそのまま出し、記録しない", async () => {
    const s = spy();
    mocks.adminRpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "この申請には添付できません" } });
    await expect(adminRpc("can_add_receipt", { p_actor: "u1", p_request: "r1" })).rejects.toEqual(new UserError("この申請には添付できません"));
    expect(s).not.toHaveBeenCalled();
  });
  it("それ以外は一般的な文にして、関数名とコードだけを記録する", async () => {
    const s = spy();
    mocks.adminRpc.mockResolvedValue({ data: null, error: { code: "23505", message: secret } });
    const e = await adminRpc("request_notify_email_change", { p_actor: "u1", p_email: "a@keio.jp", p_token_hash: "h" }).catch((x) => x);
    expect(e).toBeInstanceOf(UserError);
    expect(e.message).not.toContain(secret);
    expect(s.mock.calls).toEqual([["rpc request_notify_email_change failed: 23505"]]);
  });
});
