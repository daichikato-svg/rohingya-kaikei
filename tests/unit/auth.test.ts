import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as unknown, status: "active", role: "member" as string | null, aal: "aal1", claims: null as unknown, cookie: undefined as string | undefined, dbError: false, path: null as string | null }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`→ ${to}`); } }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (state.cookie ? { value: state.cookie } : undefined) }),
  headers: async () => ({ get: () => state.path }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user } }),
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: state.aal } }) },
    },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => {
        if (state.dbError) return { data: null, error: { code: "500" } };
        return { data: table === "profiles" ? { full_name: "架空 花子", status: state.status } : state.role && { role: state.role }, error: null };
      } }) }),
    }),
  }),
}));
const { getViewer, isMfaFresh, loginExpired, requireAdmin, requireMember, requireTreasurer } = await import("@/lib/auth");
const { issueStamp, stampSubject } = await import("@/lib/mfa-stamp");

const totp = [{ factor_type: "totp", status: "verified" }];
const user = (extra = {}) => ({ id: "u1", email: "a@keio.jp", email_confirmed_at: "2026-01-01", factors: [], ...extra });
beforeEach(() => Object.assign(state, { user: user(), status: "active", role: "member", aal: "aal1", claims: null, cookie: undefined, dbError: false, path: null }));

describe("使える人の判定", () => {
  it("利用中の会員", async () => expect(await getViewer()).toMatchObject({ id: "u1", name: "架空 花子", isTreasurer: false, isAdmin: false, aal2: false, hasTotp: false }));
  it("未ログインは null", async () => {
    state.user = null;
    expect(await getViewer()).toBeNull();
  });
  it.each(["a@gmail.com", "a@keio.jp.example.com", "a@x.keio.jp", "a@b@keio.jp", "", undefined])("メールが %s なら使えない", async (email) => {
    state.user = user({ email });
    expect(await getViewer()).toBe("blocked");
  });
  it("メール未確認・利用停止・退会・権限の行がない人は使えない", async () => {
    state.user = user({ email_confirmed_at: null });
    expect(await getViewer()).toBe("blocked");
    state.user = user();
    for (const status of ["suspended", "withdrawn"]) {
      state.status = status;
      expect(await getViewer(), status).toBe("blocked");
    }
    Object.assign(state, { status: "active", role: null });
    expect(await getViewer()).toBe("blocked");
  });
  it("DBを読めないときは、通さずにエラーにする", async () => {
    state.dbError = true;
    await expect(getViewer()).rejects.toThrow("会員情報を読み込めませんでした");
  });
});

describe("画面ごとの行き先", () => {
  const go = async (guard: () => Promise<unknown>) => guard().then(() => "表示", (e: Error) => e.message);
  it("会員画面", async () => {
    expect(await go(requireMember)).toBe("表示");
    state.status = "suspended";
    expect(await go(requireMember)).toBe("→ /auth/signout?reason=blocked");
    state.user = null;
    expect(await go(requireMember)).toBe("→ /login");
    state.path = "/expenses/0b6f5c1e-0000-4000-8000-000000000001?tab=a";
    expect(await go(requireMember), "ログインのあと元の画面に戻す").toBe("→ /login?next=%2Fexpenses%2F0b6f5c1e-0000-4000-8000-000000000001%3Ftab%3Da");
    state.path = "/treasury/reports";
    expect(await go(requireTreasurer), "会計管理画面も同じ（コードの入力はログインのあと）").toBe("→ /login?next=%2Ftreasury%2Freports");
    for (const path of ["//evil.example.com/expenses", "/", "/login?error=failed"]) {
      state.path = path;
      expect(await go(requireMember), path).toBe("→ /login");
    }
  });
  it("操作の途中でログインが切れたら、今の画面に戻るログインの画面へ案内する", async () => {
    state.path = "/expenses/new";
    expect(await loginExpired()).toEqual({ ok: false, error: "ログインが切れています。ログインし直してください", loginUrl: "/login?next=%2Fexpenses%2Fnew" });
    state.path = "https://evil.example.com/";
    expect((await loginExpired()).loginUrl).toBe("/login");
  });
  it("会計管理画面は、会計担当者で MFA を通した人だけ", async () => {
    expect(await go(requireTreasurer)).toBe("→ /");
    state.role = "treasurer";
    expect(await go(requireTreasurer)).toBe("→ /mypage/mfa");
    state.user = user({ factors: [{ factor_type: "totp", status: "unverified" }] });
    expect(await go(requireTreasurer), "登録の途中は、登録済みとみなさない").toBe("→ /mypage/mfa");
    state.user = user({ factors: totp });
    expect(await go(requireTreasurer)).toBe("→ /mfa");
    state.path = "/treasury/expenses/0b6f5c1e-0000-4000-8000-000000000001?tab=a";
    expect(await go(requireTreasurer), "コードを入れたあと元の画面に戻す").toBe("→ /mfa?next=%2Ftreasury%2Fexpenses%2F0b6f5c1e-0000-4000-8000-000000000001%3Ftab%3Da");
    state.path = "//evil.example.com/treasury";
    expect(await go(requireTreasurer), "会計管理画面以外には戻さない").toBe("→ /mfa");
    state.path = null;
    state.aal = "aal2";
    expect(await go(requireTreasurer)).toBe("表示");
    expect(await go(requireAdmin)).toBe("→ /treasury");
    state.role = "admin";
    expect(await go(requireAdmin)).toBe("表示");
  });
});

it("30分以内の操作か：同じ人の同じログインの Cookie だけが有効", async () => {
  vi.stubEnv("SUPABASE_SECRET_KEY", "test");
  const claims = { sub: "u1", session_id: "s1" };
  expect(await isMfaFresh()).toBe(false);
  state.claims = claims;
  expect(await isMfaFresh()).toBe(false);
  state.cookie = issueStamp(stampSubject(claims as never));
  expect(await isMfaFresh()).toBe(true);
  state.claims = { sub: "u1", session_id: "s2" };
  expect(await isMfaFresh()).toBe(false);
  vi.unstubAllEnvs();
});
