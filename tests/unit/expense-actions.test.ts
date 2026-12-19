import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getViewer: vi.fn(), isMfaFresh: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, isMfaFresh: mocks.isMfaFresh }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/mail/outbox", () => ({ flushOutbox: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { approveExpense } = await import("@/app/(treasury)/treasury/expenses/actions");

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const base = { id: "11111111-1111-4111-8111-111111111111", amount: "1000", reason: "" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getViewer.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222", isTreasurer: true, aal2: true });
  mocks.isMfaFresh.mockResolvedValue(true);
  mocks.rpc.mockResolvedValue({ data: null, error: null });
});

it("版番号が届いていなければ、DB に送らずに読み込み直しを案内する", async () => {
  const r = await approveExpense(form({ ...base, revision: "" }));
  expect(r).toEqual({ ok: false, error: "画面を読み込み直してから、もう一度承認してください" });
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("版番号があれば、そのまま承認の関数に渡す", async () => {
  const r = await approveExpense(form({ ...base, revision: "2" }));
  expect(r).toMatchObject({ ok: true, message: "承認しました" });
  expect(mocks.rpc).toHaveBeenCalledWith("approve_expense", { p_id: base.id, p_amount: 1000, p_reason: null, p_revision: 2 });
});
