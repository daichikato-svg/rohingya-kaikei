import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn(), signIn: vi.fn(), origin: "http://localhost:3000" as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => mocks.origin }),
  cookies: async () => ({ set: mocks.set, delete: mocks.delete }),
}));
vi.mock("@/lib/env", () => ({ supabaseUrl: () => "http://supabase.test", supabaseKey: () => "anon" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signInWithOAuth: mocks.signIn } }) }));
const { startGoogleLogin } = await import("@/app/(auth)/login/actions");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.origin = "http://localhost:3000";
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ external: { google: true } }))));
  mocks.signIn.mockResolvedValue({ data: { url: "https://accounts.google.test/o" }, error: null });
});

describe("Google ログインの開始と戻り先", () => {
  it("サイト内の戻り先は、/auth/callback にだけ送られる Cookie に入れる。OAuth の戻り先は変えない", async () => {
    expect(await startGoogleLogin("/expenses/abc?tab=1")).toEqual({ ok: true, url: "https://accounts.google.test/o" });
    expect(mocks.set).toHaveBeenCalledWith("kaikei_return", "/expenses/abc?tab=1", expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/auth/callback", maxAge: 600 }));
    expect(mocks.signIn.mock.calls[0][0].options.redirectTo).toBe("http://localhost:3000/auth/callback");
  });
  it.each([undefined, "//evil.example.com", "https://evil.example.com", "/login", 1])("戻り先が %j なら、前の戻り先も消す", async (next) => {
    expect(await startGoogleLogin(next)).toMatchObject({ ok: true });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.delete).toHaveBeenCalledWith({ name: "kaikei_return", path: "/auth/callback" });
  });
  it("ログインを始められなかったときは、Cookie に触らない", async () => {
    mocks.signIn.mockResolvedValue({ data: { url: null }, error: { status: 500 } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await startGoogleLogin("/expenses")).toMatchObject({ ok: false });
    expect(mocks.set).not.toHaveBeenCalled();
  });
});
