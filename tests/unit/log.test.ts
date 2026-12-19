import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), adminRpc: vi.fn(), signedUpload: vi.fn(), rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh, noteMfaAttempt: vi.fn(), logMfaChange: vi.fn() }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: mocks.adminRpc, storage: { from: () => ({ createSignedUploadUrl: mocks.signedUpload }) } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));

const { logUnexpected } = await import("@/lib/log");
const { requestUpload } = await import("@/app/files/actions");
const { revealMyBankAccount } = await import("@/app/(member)/mypage/actions");

const secret = "1234567 a@keio.jp token-abcdef";
const spy = () => vi.spyOn(console, "error").mockImplementation(() => {});
const logged = (s: ReturnType<typeof spy>) => s.mock.calls.map((c) => c.join(" ")).join("\n");
afterEach(() => vi.restoreAllMocks());

describe("想定外のエラーの記録", () => {
  it("処理名・種類・コードだけを残し、メッセージは残さない", () => {
    const s = spy();
    logUnexpected("x", Object.assign(new TypeError(secret), { code: "ECONNRESET" }));
    logUnexpected("y", { status: 503, message: secret });
    logUnexpected("z", "plain " + secret);
    expect(logged(s)).toBe("x failed: TypeError ECONNRESET\ny failed: unknown 503\nz failed: unknown");
  });
  it("コードが記録に向かない文字列なら残さない", () => {
    const s = spy();
    logUnexpected("x", { code: secret });
    expect(logged(s)).toBe("x failed: unknown");
  });

  it("アップロード用URLの発行で Storage が失敗したら、記録してから一般的な文を返す", async () => {
    mocks.getViewer.mockResolvedValue({ id: "33333333-3333-4333-8333-333333333333", isTreasurer: false });
    mocks.adminRpc.mockResolvedValue({ error: null });
    mocks.signedUpload.mockResolvedValue({ data: null, error: Object.assign(new Error(secret), { name: "StorageApiError", status: 500 }) });
    const s = spy();
    const r = await requestUpload({ kind: "receipt", targetId: "11111111-1111-4111-8111-111111111111", type: "image/jpeg", size: 10 });
    expect(r).toEqual({ ok: false, error: "アップロードに失敗しました" });
    expect(logged(s)).toBe("requestUpload failed: StorageApiError 500");
  });

  it("口座を復号できないときは、口座の中身を出さずに記録する", async () => {
    mocks.getViewer.mockResolvedValue({ id: "u1" });
    mocks.rpc.mockResolvedValue({ data: [{ ciphertext: "AAAA", key_version: 99 }], error: null });
    const s = spy();
    expect(await revealMyBankAccount()).toEqual({ ok: false, error: "口座情報を表示できませんでした" });
    expect(logged(s)).toMatch(/^revealMyBankAccount failed: Error$/);
  });
});
