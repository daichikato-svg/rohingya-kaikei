import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), sendMail: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/mail/send", () => ({ sendMail: mocks.sendMail }));
const { flushOutbox } = await import("@/lib/mail/outbox");

const row = (id: string, payload: unknown = { name: "n", title: "t", body: "b", link: "/" }) => ({ id, to_address: `${id}@keio.jp`, payload });
let queue: ReturnType<typeof row>[][];
const finished = () => mocks.rpc.mock.calls.filter(([name]) => name === "finish_email").map(([, a]) => [a.p_id, a.p_status, a.p_error]);
const log = vi.spyOn(console, "error").mockImplementation(() => {});

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockImplementation(async (name: string) => (name === "claim_emails" ? { data: queue.shift() ?? [], error: null } : { error: null }));
  mocks.sendMail.mockResolvedValue("sent");
});

it("なくなるまで送り、結果を1通ずつ記録する", async () => {
  queue = [[row("a"), row("b")], [row("c")]];
  mocks.sendMail.mockResolvedValueOnce("sent").mockResolvedValueOnce("skipped");
  await flushOutbox();
  expect(finished()).toEqual([["a", "sent", null], ["b", "skipped", null], ["c", "sent", null]]);
});

it("1通の失敗はほかを止めず、同じ回では繰り返さない", async () => {
  queue = [[row("a"), row("b")], [row("a")]];
  mocks.sendMail.mockRejectedValueOnce(new Error("SMTP 550"));
  await flushOutbox();
  expect(finished().sort()).toEqual([["a", "error", "SMTP 550"], ["b", "sent", null]]);
  expect(mocks.sendMail).toHaveBeenCalledTimes(2);
});

it("中身の壊れた行は送らない", async () => {
  queue = [[row("a", { name: "n" })]];
  await flushOutbox();
  expect(mocks.sendMail).not.toHaveBeenCalled();
  expect(finished()[0].slice(0, 2)).toEqual(["a", "error"]);
});

it("DBにつながらなくても、元の操作は失敗させない", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "500" } });
  await expect(flushOutbox()).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledOnce();
});

it("本番で APP_BASE_URL が未設定なら、取り出さずに送信待ちのまま残す", async () => {
  vi.stubEnv("APP_ENV", "production");
  vi.stubEnv("APP_BASE_URL", "");
  queue = [[row("a")]];
  await flushOutbox();
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith("outbox flush skipped:", expect.stringContaining("APP_BASE_URL"));
});

it("送信待ちがなくなったら、90日を過ぎた送信記録・1年を過ぎた通知・90日を過ぎたエラーの記録を消す", async () => {
  queue = [[row("a")]];
  await flushOutbox();
  const names = mocks.rpc.mock.calls.map(([name]) => name);
  expect(names.slice(-3).sort()).toEqual(["purge_old_app_errors", "purge_old_emails", "purge_old_notifications"]);
  for (const n of ["purge_old_emails", "purge_old_notifications", "purge_old_app_errors"]) expect(names.filter((x) => x === n), n).toHaveLength(1);
});

it("1つの整理に失敗しても、ほかは消し、元の操作は失敗させない", async () => {
  queue = [];
  mocks.rpc.mockImplementation(async (name: string) =>
    name === "claim_emails" ? { data: [], error: null } : name === "purge_old_emails" ? { error: { code: "500" } } : { error: null });
  await expect(flushOutbox()).resolves.toBeUndefined();
  expect(mocks.rpc).toHaveBeenCalledWith("purge_old_notifications");
  expect(mocks.rpc).toHaveBeenCalledWith("purge_old_app_errors");
  expect(log).toHaveBeenCalledWith("purge_old_emails failed: 500");
});
