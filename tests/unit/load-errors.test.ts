import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getViewer: vi.fn(), row: vi.fn(), signed: vi.fn(), exchange: vi.fn(), signOut: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getViewer: mocks.getViewer, KEIO_EMAIL: /^[^@\s]+@keio\.jp$/i }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const chain = { select: () => chain, eq: () => chain, is: () => chain, maybeSingle: mocks.row };
    return {
      from: () => chain,
      storage: { from: () => ({ createSignedUrl: mocks.signed }) },
      auth: { exchangeCodeForSession: mocks.exchange, signOut: mocks.signOut },
      rpc: mocks.rpc,
    };
  },
}));
const files = await import("@/app/files/[kind]/[id]/route");
const callback = await import("@/app/auth/callback/route");

const id = "0b6f5c1e-0000-4000-8000-000000000001";
const open = (kind: string) => files.GET(new NextRequest(`http://localhost:3000/files/${kind}/${id}`), { params: Promise.resolve({ kind, id }) });
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getViewer.mockResolvedValue({ id: "u1" });
  mocks.row.mockResolvedValue({ data: { storage_path: "a/b.jpg", report_attachment_path: "a/b.jpg", receipt_path: "a/b.jpg" }, error: null });
  mocks.signed.mockResolvedValue({ data: { signedUrl: "https://storage.example.test/signed" }, error: null });
});

describe("領収書などの表示", () => {
  it("読める行があれば、署名付きURLに移動する", async () => {
    for (const kind of ["receipt", "proof", "manual"]) {
      const r = await open(kind);
      expect(r.status, kind).toBe(307);
      expect(r.headers.get("location")).toBe("https://storage.example.test/signed");
    }
  });
  it("ログインしていないときは、ログインのあとにこのファイルを開き直せるよう、戻り先を付けてログインの画面へ", async () => {
    mocks.getViewer.mockResolvedValue(null);
    const r = await open("receipt");
    expect(r.headers.get("location")).toBe(`http://localhost:3000/login?next=${encodeURIComponent(`/files/receipt/${id}`)}`);
  });
  it("行がないときは「見つかりません」", async () => {
    mocks.row.mockResolvedValue({ data: null, error: null });
    expect((await open("receipt")).status).toBe(404);
  });
  it("DB の読み込みに失敗したときは「見つかりません」にせず、やり直しを案内して記録する", async () => {
    mocks.row.mockResolvedValue({ data: null, error: { code: "57014", message: "a@keio.jp" } });
    const r = await open("proof");
    expect(r.status).toBe(503);
    expect(await r.text()).toContain("時間をおいて");
    expect(log).toHaveBeenCalledWith("files proof failed: unknown 57014");
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@keio.jp");
  });
  it("保存先から外した画像は、署名付きURLを作らずに案内の画面へ移す（#100）", async () => {
    mocks.row.mockResolvedValue({
      data: { storage_path: "a/b.jpg", report_attachment_path: "a/b.jpg", receipt_path: "a/b.jpg", archived_at: "2028-04-01T00:00:00Z", attachment_archived_at: "2028-04-01T00:00:00Z", receipt_archived_at: "2028-04-01T00:00:00Z" },
      error: null,
    });
    for (const kind of ["receipt", "proof", "manual"]) {
      const r = await open(kind);
      expect(r.status, kind).toBe(307);
      expect(r.headers.get("location"), kind).toBe("http://localhost:3000/files/archived");
      expect(r.headers.get("cache-control"), kind).toBe("private, no-store");
    }
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("Storage にファイルがないときは「見つかりません」のまま、記録だけ残す", async () => {
    mocks.signed.mockResolvedValue({ data: null, error: { status: 400 } });
    expect((await open("manual")).status).toBe(404);
    expect(log).toHaveBeenCalledWith("createSignedUrl failed: unknown 400");
  });
});

describe("ログインの記録", () => {
  const login = () => callback.GET(new NextRequest("http://localhost:3000/auth/callback?code=c"));
  const target = (r: Response) => new URL(r.headers.get("location")!).pathname + new URL(r.headers.get("location")!).search;
  beforeEach(() => mocks.exchange.mockResolvedValue({ data: { user: { email: "a@keio.jp", email_confirmed_at: "2026-01-01" } }, error: null }));

  it("記録に失敗しても、ログインは続けてサーバーの記録に残す（メールアドレスは残さない）", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "57014", message: "a@keio.jp" } });
    expect(target(await login())).toBe("/");
    expect(log).toHaveBeenCalledWith("log_login failed: unknown 57014");
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@keio.jp");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
  describe("ログインのあとの戻り先", () => {
    const withCookie = (value: string, query = "code=c") => {
      const request = new NextRequest(`http://localhost:3000/auth/callback?${query}`);
      request.cookies.set("kaikei_return", value);
      return callback.GET(request);
    };
    const cleared = (r: Response) => /kaikei_return=;.*Path=\/auth\/callback/i.test(r.headers.get("set-cookie") ?? "");
    beforeEach(() => mocks.rpc.mockResolvedValue({ error: null }));

    it("ログインできたら、元の画面に戻して Cookie を消す", async () => {
      for (const path of ["/expenses/0b6f5c1e-0000-4000-8000-000000000001", "/treasury/reports?mode=year"]) {
        const r = await withCookie(path);
        expect(target(r), path).toBe(path);
        expect(new URL(r.headers.get("location")!).origin).toBe("http://localhost:3000");
        expect(cleared(r)).toBe(true);
      }
    });
    it.each(["//evil.example.com", "https://evil.example.com/", "/\\evil.example.com", "/\t/evil.example.com", "/login", "/mfa?next=%2Ftreasury"])("戻り先が %j ならホームへ", async (value) => {
      const r = await withCookie(value);
      expect(target(r)).toBe("/");
      expect(cleared(r)).toBe(true);
    });
    it("Cookie がなければホームへ", async () => {
      expect(target(await login())).toBe("/");
    });
    it("中止・失敗のときは、やり直しても戻れるように戻り先をログインの画面に引き継ぐ", async () => {
      expect(target(await withCookie("/expenses", "error=access_denied"))).toBe("/login?error=cancelled&next=%2Fexpenses");
      mocks.exchange.mockResolvedValue({ data: {}, error: { status: 400 } });
      const r = await withCookie("/expenses");
      expect(target(r)).toBe("/login?error=failed&next=%2Fexpenses");
      expect(cleared(r)).toBe(true);
    });
    it("使えないアカウントのときは、戻り先を引き継がない", async () => {
      mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
      expect(target(await withCookie("/expenses"))).toBe("/login?error=blocked");
      expect(target(await withCookie("/expenses", "error=server_error&error_description=keio.jp+only"))).toBe("/login?error=domain");
    });
  });

  it("利用停止の人（権限エラー）はログアウトさせる", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
    expect(target(await login())).toBe("/login?error=blocked");
    expect(mocks.signOut).toHaveBeenCalled();
  });
});
