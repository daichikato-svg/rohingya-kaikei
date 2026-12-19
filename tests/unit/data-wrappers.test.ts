import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DB を呼ぶ薄いラッパーが、失敗を「0件」と取り違えず、DB の結果を作り変えないこと
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), adminFrom: vi.fn() }));
vi.mock("@/lib/action", () => ({ rpc: mocks.rpc }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.adminFrom }) }));
const { getFiscalYear, getReportSummary, getYearly } = await import("@/lib/reports");
const { getPaidTotals, getCategories, must } = await import("@/lib/queries");
const { getReversedIds } = await import("@/lib/ledger");
const { encryptBankAccount, decryptBankAccount, getMyBankAccountForEdit } = await import("@/lib/crypto/bank");

/** supabase-js の問い合わせのように、どのメソッドをつないでも最後に result を返す */
function chain(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "is", "order"]) q[m] = vi.fn(() => q);
  q.maybeSingle = vi.fn(async () => result);
  q.then = (resolve: (v: unknown) => void) => resolve(result);
  return q;
}

const summary = {
  income_total: 1000, collection_income: 500, other_income: 500, income_count: 2,
  expense_total: 300, request_expense: 300, manual_expense: 0,
  request_count: 1, requested_total: 300, approved_total: 300, request_paid_total: 300, pending_payment_total: 0,
  net: 700, opening_balance: 0, opening_registered: false, closing_balance: 700,
  income_by_category: [{ name: "三田祭", amount: 1000 }], expense_by_category: [{ name: "交通費", amount: 300 }],
  months: [{ month: "2026-04", income: 1000, expense: 300, balance: 700 }],
};

beforeEach(() => vi.clearAllMocks());

describe("集計の呼び出し", () => {
  it("月（YYYY-MM）を月初の日付にして DB 関数に渡し、結果をそのまま返す", async () => {
    mocks.rpc.mockResolvedValueOnce(summary);
    await expect(getReportSummary("2026-04", "2027-03", "cash")).resolves.toEqual(summary);
    expect(mocks.rpc).toHaveBeenCalledWith("report_summary", { p_from_month: "2026-04-01", p_to_month: "2027-03-01", p_basis: "cash" });
  });
  it("DB の結果の形が違えば、0 として表示せずに止める", async () => {
    mocks.rpc.mockResolvedValueOnce({ ...summary, net: null });
    await expect(getReportSummary("2026-04", "2026-04", "activity")).rejects.toThrow();
    mocks.rpc.mockResolvedValueOnce([{ year: 2026, income: "1000", expense: 0 }]);
    await expect(getYearly(2026, 5, "cash")).rejects.toThrow();
  });
  it("年度の範囲は DB の年度のきまりから月で返す", async () => {
    mocks.rpc.mockImplementation(async (name: string) =>
      name === "fiscal_year_of" ? 2025 : name === "fiscal_year_start" ? "2025-04-01" : "2026-03-31");
    await expect(getFiscalYear("2026-03-31")).resolves.toEqual({ year: 2025, from: "2025-04", to: "2026-03" });
    expect(mocks.rpc).toHaveBeenCalledWith("fiscal_year_of", { p_date: "2026-03-31" });
  });
});

describe("読み込みの失敗", () => {
  it("エラーは「0件」にせず例外にする（エラーの中身はコードだけ）", () => {
    expect(() => must({ data: null, error: { code: "42501" } })).toThrow("query failed: 42501");
    expect(must({ data: [1], error: null })).toEqual([1]);
  });
  it("振込済みの合計：ID がなければ DB を呼ばない。失敗は例外にする", async () => {
    await expect(getPaidTotals([])).resolves.toEqual(new Map());
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({ data: [{ request_id: "a", paid: 400 }], error: null });
    await expect(getPaidTotals(["a"])).resolves.toEqual(new Map([["a", 400]]));
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST301" } });
    await expect(getPaidTotals(["a"])).rejects.toThrow("query failed");
  });
  it("区分の選択肢は有効なものと、いま選ばれているものだけ", async () => {
    mocks.from.mockReturnValueOnce(chain({ data: [{ id: "a", is_active: true }, { id: "b", is_active: false }, { id: "c", is_active: false }], error: null }));
    await expect(getCategories("income", "c")).resolves.toEqual([{ id: "a", is_active: true }, { id: "c", is_active: false }]);
  });
  it("取消済みの取引ID：ID がなければ DB を呼ばず、失敗は例外にする", async () => {
    const client = { from: mocks.from } as never;
    await expect(getReversedIds(client, [])).resolves.toEqual(new Set());
    expect(mocks.from).not.toHaveBeenCalled();
    mocks.from.mockReturnValueOnce(chain({ data: [{ reverses_id: "x" }], error: null }));
    await expect(getReversedIds(client, ["x", "y"])).resolves.toEqual(new Set(["x"]));
    mocks.from.mockReturnValueOnce(chain({ data: null, error: { code: "42501" } }));
    await expect(getReversedIds(client, ["x"])).rejects.toThrow("query failed: 42501");
  });
});

describe("口座情報の鍵と変更用の初期値", () => {
  const account = { bankName: "架空銀行", branchName: "本店", accountType: "普通", accountNumber: "1234567", accountHolder: "カクウ タロウ" };
  beforeEach(() => {
    vi.stubEnv("BANK_ENCRYPTION_KEYS", JSON.stringify({ "1": randomBytes(32).toString("base64") }));
    vi.stubEnv("BANK_ENCRYPTION_ACTIVE_VERSION", "1");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("鍵がない・JSON でない・32バイトでないときは、鍵を出さずに止める", () => {
    vi.stubEnv("BANK_ENCRYPTION_KEYS", "not json");
    expect(() => encryptBankAccount("u", account)).toThrow("JSON として読めません");
    vi.stubEnv("BANK_ENCRYPTION_KEYS", JSON.stringify({ "1": "c2hvcnQ=" }));
    expect(() => encryptBankAccount("u", account)).toThrow("32バイトではありません");
    vi.stubEnv("BANK_ENCRYPTION_KEYS", JSON.stringify({ "1": randomBytes(32).toString("base64") }));
    vi.stubEnv("BANK_ENCRYPTION_ACTIVE_VERSION", "2");
    expect(() => encryptBankAccount("u", account)).toThrow("バージョン 2");
  });
  it("変更用の初期値には口座番号を含めず、末尾4桁だけ返す", async () => {
    const { ciphertext, keyVersion } = encryptBankAccount("u1", account);
    const q = chain({ data: { ciphertext, key_version: keyVersion, account_last4: "4567" }, error: null });
    mocks.adminFrom.mockReturnValueOnce(q);
    const got = await getMyBankAccountForEdit("u1");
    expect(got).toEqual({ bankName: "架空銀行", branchName: "本店", accountType: "普通", accountHolder: "カクウ タロウ", last4: "4567" });
    expect(JSON.stringify(got)).not.toContain("1234567");
    expect(q.eq).toHaveBeenCalledWith("user_id", "u1");
    expect(decryptBankAccount("u1", ciphertext, keyVersion).accountNumber).toBe("1234567");
  });
  it("口座がなければ null、読み込みの失敗は例外にする", async () => {
    mocks.adminFrom.mockReturnValueOnce(chain({ data: null, error: null }));
    await expect(getMyBankAccountForEdit("u1")).resolves.toBeNull();
    mocks.adminFrom.mockReturnValueOnce(chain({ data: null, error: { code: "500" } }));
    await expect(getMyBankAccountForEdit("u1")).rejects.toThrow("query failed: 500");
  });
});
