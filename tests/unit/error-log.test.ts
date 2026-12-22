import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/error-log");
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), createAdminClient: vi.fn(), after: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("next/server", () => ({ after: mocks.after }));

const { recordAppError, recordRequestError, scheduleAppError, cleanPath } = await import("@/lib/error-log");
const { logUnexpected, logRpcFailure } = await import("@/lib/log");
const { onRequestError } = await import("@/instrumentation");

const secret = "口座 1234567 a@keio.jp token-abcdef";
const sent = () => mocks.rpc.mock.calls.map(([name, args]) => [name, args]);
const errorLog = () => vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createAdminClient.mockReturnValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ error: null });
  // after に渡した処理は、その場で実行する
  mocks.after.mockImplementation((task: () => unknown) => void task());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("想定外のエラーを DB に残す", () => {
  it("処理名・種類・コードだけを送り、メッセージ本文・メールアドレスは送らない", async () => {
    errorLog();
    logUnexpected("requestUpload", Object.assign(new TypeError(secret), { code: "ECONNRESET" }));
    logUnexpected("y", { status: 503, message: secret });
    logUnexpected("z", "plain " + secret);
    logUnexpected("w", { code: secret });
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(4));
    expect(sent()).toEqual([
      ["record_app_error", { p_source: "requestUpload", p_name: "TypeError", p_code: "ECONNRESET", p_path: undefined, p_digest: undefined }],
      ["record_app_error", { p_source: "y", p_name: "unknown", p_code: "503", p_path: undefined, p_digest: undefined }],
      ["record_app_error", { p_source: "z", p_name: "unknown", p_code: undefined, p_path: undefined, p_digest: undefined }],
      ["record_app_error", { p_source: "w", p_name: "unknown", p_code: undefined, p_path: undefined, p_digest: undefined }],
    ]);
    const all = JSON.stringify(sent());
    for (const s of ["@", "1234567", "token", "口座"]) expect(all).not.toContain(s);
  });

  it("エラーの種類が記録に向かない文字列なら、unknown にする", async () => {
    errorLog();
    const e = new Error("x");
    e.name = `bad name ${secret}`;
    logUnexpected("x", e);
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledOnce());
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_name: "unknown" });
  });

  it("応答のあと（after）に記録する。リクエストの外で after が使えなくても記録する", async () => {
    scheduleAppError({ source: "a", name: "Error" });
    expect(mocks.after).toHaveBeenCalledOnce();
    mocks.after.mockImplementation(() => {
      throw new Error("outside request");
    });
    scheduleAppError({ source: "b", name: "Error" });
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
  });

  it("DB 関数の想定外の失敗も残す。権限がない（42501）のは残さない", async () => {
    errorLog();
    logRpcFailure("approve_expense", { code: "23505" });
    logRpcFailure("approve_expense", { code: "42501" });
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledOnce());
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_source: "rpc.approve_expense", p_name: "PostgrestError", p_code: "23505" });
  });

  it("記録に失敗しても例外を出さず、元の処理を止めない", async () => {
    const log = errorLog();
    mocks.rpc.mockResolvedValueOnce({ error: { code: "PGRST301", message: secret } });
    await expect(recordAppError({ source: "a", name: "Error" })).resolves.toBeUndefined();
    mocks.rpc.mockRejectedValueOnce(new TypeError(secret));
    await expect(recordAppError({ source: "a", name: "Error" })).resolves.toBeUndefined();
    mocks.createAdminClient.mockImplementationOnce(() => {
      throw new Error("環境変数 SUPABASE_SECRET_KEY が設定されていません");
    });
    await expect(recordAppError({ source: "a", name: "Error" })).resolves.toBeUndefined();
    expect(() => logUnexpected("x", new Error(secret))).not.toThrow();
    // 失敗の記録にも、本文は出さない
    expect(log.mock.calls.flat().join("\n")).not.toContain("@");
  });

  it("記録の失敗が、また記録を呼んで繰り返すことはない", async () => {
    const log = errorLog();
    mocks.rpc.mockResolvedValue({ error: { code: "500" } });
    logUnexpected("x", new Error("boom"));
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith("record_app_error failed: 500"));
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.after).toHaveBeenCalledOnce();
    mocks.rpc.mockRejectedValue(new Error("network"));
    await recordAppError({ source: "y", name: "Error" });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.after).toHaveBeenCalledOnce();
  });
});

describe("捕まえられなかったエラー（instrumentation.ts の onRequestError）", () => {
  const request = { path: "/treasury/members/0b6f5c1e-0000-4000-8000-000000000001?q=a@keio.jp", method: "GET", headers: { cookie: "token-abcdef" } };
  const context = { routerKind: "App Router", routePath: "/treasury/members/[id]", routeType: "render", renderSource: "react-server-components", revalidateReason: undefined } as const;

  it("ルートの形とエラー番号（digest）を残し、メッセージ・ヘッダー・実際のパスは残さない", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await onRequestError(Object.assign(new Error(secret), { digest: "1234567890" }), request, context);
    expect(sent()).toEqual([["record_app_error", { p_source: "request.render", p_name: "Error", p_code: undefined, p_path: "/treasury/members/[id]", p_digest: "1234567890" }]]);
    const all = JSON.stringify(sent());
    for (const s of ["@", "token", "0b6f5c1e", "?"]) expect(all).not.toContain(s);
  });

  it("Edge では記録しない。記録に失敗しても例外を出さない", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await onRequestError(new Error("x"), request, context);
    expect(mocks.rpc).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    errorLog();
    mocks.rpc.mockRejectedValue(new Error("down"));
    await expect(onRequestError(new Error("x"), request, context)).resolves.toBeUndefined();
  });

  it("digest が記録に向かない形なら残さない", async () => {
    await recordRequestError(Object.assign(new Error("x"), { digest: "a@keio.jp" }), { routeType: "action", routePath: "/treasury/settings" });
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_source: "request.action", p_digest: undefined });
  });

  it("パスからクエリと # 以降を除き、パスの形でなければ残さない", () => {
    expect(cleanPath("/treasury/settings?x=a@keio.jp#y")).toBe("/treasury/settings");
    expect(cleanPath("https://example.com/")).toBeNull();
    expect(cleanPath("/files/a@keio.jp")).toBeNull();
    expect(cleanPath("/x/a%40keio.jp")).toBeNull();
    expect(cleanPath("/a b")).toBeNull();
    expect(cleanPath(null)).toBeNull();
  });
});
