import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: vi.fn(), isMfaFresh: vi.fn(), loginExpired: vi.fn() }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));

const { revealDecryptedBankAccount } = await import("@/lib/bank-reveal");
const { encryptBankAccount } = await import("@/lib/crypto/bank");

const userId = "11111111-1111-4111-8111-111111111111";
const account = { bankName: "架空銀行", branchName: "本店", accountType: "普通", accountNumber: "7654321", accountHolder: "テスト タロウ" };
const logged = () => (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => c.join(" ")).join("\n");

beforeEach(() => {
  vi.stubEnv("BANK_ENCRYPTION_KEYS", JSON.stringify({ 1: randomBytes(32).toString("base64") }));
  vi.stubEnv("BANK_ENCRYPTION_ACTIVE_VERSION", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  mocks.rpc.mockReset();
});

it("登録された口座を復号して返す", async () => {
  const { ciphertext, keyVersion } = encryptBankAccount(userId, account);
  mocks.rpc.mockResolvedValue({ data: [{ ciphertext, key_version: keyVersion }], error: null });
  expect(await revealDecryptedBankAccount("test", userId)).toEqual({ ok: true, account });
  expect(mocks.rpc).toHaveBeenCalledWith("reveal_bank_account", { p_user: userId });
  expect(logged()).toBe("");
});

it("口座が登録されていなければ、その旨を返す", async () => {
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  expect(await revealDecryptedBankAccount("test", userId)).toEqual({ ok: false, error: "口座が登録されていません" });
  expect(logged()).toBe("");
});

it("DB関数が利用者向けの文を返したら、そのまま返す", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "会員が見つかりません" } });
  expect(await revealDecryptedBankAccount("test", userId)).toEqual({ ok: false, error: "会員が見つかりません" });
  expect(logged()).toBe("");
});

it("復号できないなど想定外のときは、口座の中身を出さずに処理名で記録し、一般的な文を返す", async () => {
  // 別の会員の暗号文は復号できない
  const { ciphertext, keyVersion } = encryptBankAccount("22222222-2222-4222-8222-222222222222", account);
  mocks.rpc.mockResolvedValue({ data: [{ ciphertext, key_version: keyVersion }], error: null });
  expect(await revealDecryptedBankAccount("revealBankAccount", userId)).toEqual({ ok: false, error: "口座情報を表示できませんでした" });
  expect(logged()).toMatch(/^revealBankAccount failed: Error$/);
  expect(logged()).not.toContain(account.accountNumber);
});
