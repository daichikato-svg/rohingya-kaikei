import { describe, expect, it, vi } from "vitest";
import { authCookieOptions } from "@/lib/mfa-stamp";
import { loginUrl, RETURN_COOKIE, returnCookieOptions, returnPath } from "@/lib/return-path";

describe("ログインのあとの戻り先", () => {
  it.each([
    "/expenses",
    "/expenses/0b6f5c1e-0000-4000-8000-000000000001",
    "/treasury/reports?mode=month&month=2026-12",
    "/treasury/members/",
    "/treasury/expenses?name=%E8%8A%B1%E5%AD%90+%E5%A4%AA%E9%83%8E&page=2",
    "/files/receipt/0b6f5c1e-0000-4000-8000-000000000001",
  ])("サイト内の %s は戻り先にする", (path) => {
    expect(returnPath(path)).toBe(path);
  });

  it.each([
    "https://evil.example.com/expenses",
    "//evil.example.com",
    "//evil.example.com/expenses",
    "/expenses//evil.example.com",
    "/\\evil.example.com",
    "\\/evil.example.com",
    "/\t/evil.example.com",
    "/\n/evil.example.com",
    "/expenses\r\n",
    "/expenses\u0000",
    "/expenses\u007f",
    "javascript:alert(1)",
    "/javascript:alert(1)",
    "/expenses?next=https://evil.example.com",
    "/expenses/../treasury",
    "/expenses/./a",
    "/expenses#a",
    "/expenses?a=<script>",
    "/経費",
    "expenses",
    "/",
    "/?a=1",
    "",
    "/" + "a".repeat(400),
    null,
    undefined,
    1,
    ["/expenses"],
  ])("%j は受け付けない", (path) => {
    expect(returnPath(path)).toBeNull();
  });

  it.each(["/login", "/login?error=failed", "/auth/callback", "/auth/signout", "/mfa", "/mfa?next=%2Ftreasury", "/notify-email?token=abc"])(
    "ログインや確認の途中の画面 %s には戻さない",
    (path) => expect(returnPath(path)).toBeNull(),
  );

  it("名前が似ているだけの画面は戻り先にする", () => {
    expect(returnPath("/login-help")).toBe("/login-help");
    expect(returnPath("/mfa2")).toBe("/mfa2");
  });

  it("ログインの画面の URL には、使える戻り先だけを付ける", () => {
    expect(loginUrl("/treasury/reports?mode=year")).toBe("/login?next=%2Ftreasury%2Freports%3Fmode%3Dyear");
    expect(loginUrl("//evil.example.com")).toBe("/login");
    expect(loginUrl("/")).toBe("/login");
    expect(loginUrl(null)).toBe("/login");
  });

  it("戻り先の Cookie は、JavaScript から読めず、/auth/callback にだけ短い期限で送られる", () => {
    expect(RETURN_COOKIE).toBe("kaikei_return");
    expect(returnCookieOptions).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/auth/callback", maxAge: 600 });
    // Secure は本番だけ（ログインの Cookie と同じ判定）
    expect(returnCookieOptions.secure).toBe(authCookieOptions.secure);
    expect(returnCookieOptions.secure).toBe(false);
  });
});

it("本番では、戻り先の Cookie に Secure を付ける", async () => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_BASE_URL", "https://kaikei.example");
  try {
    const { returnCookieOptions: prod } = await import("@/lib/return-path");
    expect(prod.secure).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
