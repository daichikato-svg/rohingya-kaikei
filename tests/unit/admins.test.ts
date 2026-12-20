import { beforeEach, describe, expect, it, vi } from "vitest";

const builder = { select: vi.fn(), eq: vi.fn(), result: { count: 1 as number | null, error: null as { code: string } | null } };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      expect(table).toBe("profiles");
      const chain = {
        select: (...a: unknown[]) => (builder.select(...a), chain),
        eq: (...a: unknown[]) => (builder.eq(...a), chain),
        then: (resolve: (v: unknown) => unknown) => resolve(builder.result),
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/log", () => ({ logUnexpected: vi.fn() }));
const { countActiveAdmins, isAdminShortage, isLastAdmin, RECOMMENDED_ADMINS } = await import("@/lib/admins");

describe("管理者の人数", () => {
  beforeEach(() => {
    builder.select.mockClear();
    builder.eq.mockClear();
  });

  it("利用中の管理者だけを、件数だけで数える", async () => {
    builder.result = { count: 3, error: null };
    expect(await countActiveAdmins()).toBe(3);
    expect(builder.select).toHaveBeenCalledWith(expect.stringContaining("!inner"), { count: "exact", head: true });
    expect(builder.eq).toHaveBeenCalledWith("status", "active");
    expect(builder.eq).toHaveBeenCalledWith("user_roles.role", "admin");
  });

  it("読めなかったときは null にして、0人と取り違えない", async () => {
    builder.result = { count: null, error: { code: "57014" } };
    expect(await countActiveAdmins()).toBeNull();
  });

  it("2人以上を勧める。上限はない", () => {
    expect(RECOMMENDED_ADMINS).toBe(2);
    expect(isAdminShortage(0)).toBe(true);
    expect(isAdminShortage(1)).toBe(true);
    expect(isAdminShortage(2)).toBe(false);
    expect(isAdminShortage(50)).toBe(false);
    // 数が分からないときは注意を出さない
    expect(isAdminShortage(null)).toBe(false);
  });

  it("最後の管理者は、利用中の管理者が1人以下のときのその管理者だけ", () => {
    expect(isLastAdmin({ role: "admin", status: "active" }, 1)).toBe(true);
    expect(isLastAdmin({ role: "admin", status: "active" }, 2)).toBe(false);
    expect(isLastAdmin({ role: "treasurer", status: "active" }, 1)).toBe(false);
    expect(isLastAdmin({ role: "member", status: "active" }, 0)).toBe(false);
    // 停止中の管理者は数に入らないので、再開や退会の操作は残す（DB が判断する）
    expect(isLastAdmin({ role: "admin", status: "suspended" }, 1)).toBe(false);
    // 数が分からないときは画面の操作を残し、DB 関数に止めてもらう
    expect(isLastAdmin({ role: "admin", status: "active" }, null)).toBe(false);
  });
});
