import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getViewer: vi.fn(),
  rpc: vi.fn(),
  logMfaChange: vi.fn(),
  challengeAndVerify: vi.fn(),
  unenroll: vi.fn(),
  adminRpc: vi.fn(),
  cookieDelete: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: mocks.cookieDelete, set: vi.fn() }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
// 認証コードの確認（checkTotpCode）は本物を使い、回数の記録は DB の関数（rpc）の呼び出しで確かめる
vi.mock("@/lib/auth", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/auth")>()), getViewer: mocks.getViewer, logMfaChange: mocks.logMfaChange }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: mocks.rpc,
    auth: { mfa: { listFactors: async () => ({ data: { totp: [{ id: "f1" }], all: [] } }), challengeAndVerify: mocks.challengeAndVerify, unenroll: mocks.unenroll } },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.adminRpc }) }));

const { totpCode, notifyToken } = await import("@/lib/validation/fields");
const { removeTotp } = await import("@/app/(member)/mypage/actions");
const { confirmNotifyEmail } = await import("@/app/notify-email/actions");

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getViewer.mockResolvedValue({ id: "u1" });
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.challengeAndVerify.mockResolvedValue({ error: null });
  mocks.unenroll.mockResolvedValue({ error: null });
});

describe("認証コードの形式", () => {
  it.each([["123456", "123456"], ["123 456", "123456"], [" 123456 ", "123456"], ["１２３４５６", "123456"]])("%j は %s として受け付ける", (v, expected) => {
    expect(totpCode.parse(v)).toBe(expected);
  });
  it.each(["", "12345", "1234567", "abcdef", null, undefined])("%j は受け付けない", (v) => {
    expect(totpCode.safeParse(v).success).toBe(false);
  });
});

describe("認証アプリの登録を外す", () => {
  it("区切りの入ったコードでも外せる", async () => {
    expect(await removeTotp(form({ code: "123 456" }))).toMatchObject({ ok: true });
    expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: "f1", code: "123456" });
  });
  it.each(["", "abc", "12345"])("形式が違うコード %j では、試行回数を使わず Auth にも送らない", async (code) => {
    expect(await removeTotp(form({ code }))).toEqual({ ok: false, error: "6桁の数字を入力してください" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });
});

describe("通知先メールの確認トークン", () => {
  const valid = "A".repeat(42) + "_";
  it("発行した形のトークンだけを受け付ける", () => {
    expect(notifyToken.safeParse(valid).success).toBe(true);
    for (const v of ["", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "="]) expect(notifyToken.safeParse(v).success, v).toBe(false);
  });
  it("形が違うトークンでは DB に問い合わせない", async () => {
    expect(await confirmNotifyEmail(form({ token: "x" }))).toMatchObject({ ok: false });
    expect(await confirmNotifyEmail(new FormData())).toMatchObject({ ok: false });
    expect(mocks.adminRpc).not.toHaveBeenCalled();
  });
  it("正しい形なら DB で確かめる", async () => {
    mocks.adminRpc.mockResolvedValue({ data: true, error: null });
    expect(await confirmNotifyEmail(form({ token: valid }))).toMatchObject({ ok: true });
    expect(mocks.adminRpc).toHaveBeenCalledWith("confirm_notify_email_change", { p_token_hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });
});
