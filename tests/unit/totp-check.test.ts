import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  rpc: vi.fn(),
  challengeAndVerify: vi.fn(),
  findFactor: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: vi.fn() }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: mocks.rpc, auth: { mfa: { challengeAndVerify: mocks.challengeAndVerify } } }),
}));

const { checkTotpCode } = await import("@/lib/auth");

const NOT_FOUND = "認証アプリが登録されていません";
const check = (code: string | null) => checkTotpCode(code, mocks.findFactor, NOT_FOUND);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.calls.length = 0;
  mocks.findFactor.mockImplementation(async () => {
    mocks.calls.push("findFactor");
    return { id: "f1", status: "verified" };
  });
  mocks.rpc.mockImplementation(async (name: string) => {
    mocks.calls.push(name);
    return { error: null };
  });
  mocks.challengeAndVerify.mockImplementation(async () => {
    mocks.calls.push("challengeAndVerify");
    return { error: null };
  });
});

describe("認証コードの確認（checkTotpCode）", () => {
  it("正しいコードなら、形の確認 → 認証アプリを探す → 回数の記録 → Auth への確認 の順に進み、認証アプリを返す", async () => {
    const result = await check("１２３ ４５６");
    expect(result).toMatchObject({ ok: true, factor: { id: "f1", status: "verified" } });
    expect(mocks.calls).toEqual(["findFactor", "note_mfa_attempt", "challengeAndVerify"]);
    expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: "f1", code: "123456" });
  });

  it.each(["", "abc", "12345", "1234567", null])("形が違うコード %j では、回数を使わず Auth にも送らない", async (code) => {
    expect(await check(code)).toEqual({ ok: false, error: "6桁の数字を入力してください" });
    expect(mocks.findFactor).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("認証アプリが見つからないときは、呼び出し側の文言を返し、回数を使わない", async () => {
    mocks.findFactor.mockResolvedValue(undefined);
    expect(await check("123456")).toEqual({ ok: false, error: NOT_FOUND });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("回数の上限を超えたら案内を返し、Auth に送らない", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "P0001", message: "試行回数の上限に達しました" } });
    expect(await check("123456")).toEqual({ ok: false, error: "試行回数の上限に達しました" });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("コードが違うか期限切れなら、その旨を返す", async () => {
    mocks.challengeAndVerify.mockResolvedValue({ error: { code: "mfa_verification_failed" } });
    expect(await check("123456")).toEqual({ ok: false, error: "コードが違うか、期限が切れています" });
    expect(mocks.rpc).toHaveBeenCalledWith("note_mfa_attempt");
  });
});
