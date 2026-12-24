import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sniffType } from "@/lib/files";
import { dateText, dateTimeText, isMonth, monthText, todayJst, yenText } from "@/lib/format";
import { inAppBrowser } from "@/lib/in-app-browser";
import { auditLabel } from "@/lib/labels";
import { txnTitle } from "@/lib/ledger";
import { renderMail } from "@/lib/mail/templates";
import { isUuid, pageRange, parsePage } from "@/lib/paging";
import { readSearch, toQuery } from "@/lib/search";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("日付と金額の表示", () => {
  it("「今日」は日本時間で決まる", () => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-03-31T14:59:59Z");
    expect(todayJst()).toBe("2026-03-31");
    vi.setSystemTime("2026-03-31T15:00:00Z");
    expect(todayJst()).toBe("2026-04-01");
  });
  it("日時は日本時間で、値がなければ「—」", () => {
    expect(dateTimeText("2026-12-31T15:30:00Z")).toMatch(/2027\/01\/01 0:30/);
    expect([dateTimeText(null), dateText(null), yenText(null), yenText(undefined)]).toEqual(["—", "—", "—", "—"]);
    expect([dateText("2026-04-01"), monthText("2026-04"), yenText(0), yenText(1234567)]).toEqual(["2026/4/1", "2026年4月", "0円", "1,234,567円"]);
  });
  it("月の形だけを受け付ける", () => {
    expect(["2026-01", "2026-12"].every(isMonth)).toBe(true);
    expect(["2026-00", "2026-1", "1999-01", "2026-01-01", "", undefined, "2026-01' or 1=1"].some(isMonth)).toBe(false);
  });
});

describe("一覧のページと検索条件", () => {
  it("おかしなページ番号は1ページ目にする", () => {
    expect(["3", "0", "-5", "abc", undefined, "2.9", "Infinity", "99999999"].map(parsePage)).toEqual([3, 1, 1, 1, 1, 2, 10_000, 10_000]);
    expect([pageRange(1), pageRange(2)]).toEqual([[0, 30], [30, 60]]);
  });
  it("UUID だけを通す", () => {
    expect(isUuid("00000000-0000-4000-8000-000000000001")).toBe(true);
    expect(["", "1", "00000000-0000-4000-8000-00000000000g", "00000000-0000-4000-8000-000000000001,x"].some(isUuid)).toBe(false);
  });
  it("同じ名前の条件は最初だけを使い、空は捨てる", async () => {
    expect(await readSearch(Promise.resolve({ a: ["1", "2"], b: "", c: undefined, d: "x" }))).toEqual({ a: "1", d: "x" });
    expect(toQuery({ name: "花子 & 太郎", page: "2", type: undefined, month: "" })).toBe("?name=%E8%8A%B1%E5%AD%90+%26+%E5%A4%AA%E9%83%8E&page=2");
  });
});

it("メールにはリンクと結果だけを書く", () => {
  vi.stubEnv("APP_BASE_URL", "https://example.com/");
  const mail = renderMail({ name: "架空 花子", title: "経費申請が承認されました", body: "振込をお待ちください。", link: "/expenses/1" });
  expect(mail.subject).toBe("【会計局】経費申請が承認されました");
  expect(mail.text).toContain("架空 花子 さん");
  expect(mail.text).toContain("\nhttps://example.com/expenses/1\n");
});

it("リンクのいらないメール（利用停止の連絡など）にはリンクを載せない", () => {
  vi.stubEnv("APP_BASE_URL", "https://example.com");
  const mail = renderMail({ name: "架空 花子", title: "アカウントの利用が停止されました", body: "詳しくは会計担当者に連絡してください。", link: null });
  expect(mail.text).not.toContain("アプリで確認する");
  expect(mail.text).not.toContain("https://");
});

it("本番で APP_BASE_URL が未設定なら、localhost のリンクを送らずに止める", () => {
  vi.stubEnv("APP_ENV", "production");
  vi.stubEnv("APP_BASE_URL", "");
  expect(() => renderMail({ name: "架空 花子", title: "t", body: "b", link: "/" })).toThrow(/APP_BASE_URL/);
  vi.stubEnv("APP_ENV", "development");
  expect(renderMail({ name: "架空 花子", title: "t", body: "b", link: "/" }).text).toContain("http://localhost:3000/");
});

it("台帳の取引名", () => {
  const base = { categories: { name: "その他" }, income_records: null, manual_expenses: null, expense_requests: null, collection_members: null };
  expect([
    txnTitle({ ...base, income_records: { title: "売上" } }),
    txnTitle({ ...base, manual_expenses: { title: "会場費" } }),
    txnTitle({ ...base, expense_requests: { applicant: { full_name: "花子" } } }),
    txnTitle({ ...base, collection_members: { member: { full_name: "太郎" } } }),
    txnTitle(base),
  ]).toEqual(["売上", "会場費", "経費：花子", "徴収：太郎", "その他"]);
});

it("画像の形式を先頭の数バイトから判定する", () => {
  const bytes = (...v: (number | string)[]) => new Uint8Array(v.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));
  expect(sniffType(bytes(0x89, "PNG", 13, 10, 26, 10))).toBe("image/png");
  expect(sniffType(bytes("RIFF", 0, 0, 0, 0, "WEBP"))).toBe("image/webp");
  expect(sniffType(bytes("RIFF", 0, 0, 0, 0, "WAVE"))).toBeNull();
  expect(sniffType(bytes())).toBeNull();
});

it("アプリ内ブラウザを見分ける", () => {
  expect(inAppBrowser("Mozilla/5.0 (iPhone) Safari Line/15.0.0")).toBe("LINE");
  expect(inAppBrowser("Mozilla/5.0 (iPhone) Instagram 350.0")).toBe("Instagram");
  expect(inAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1")).toBeNull();
  expect(inAppBrowser("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36")).toBeNull();
  expect(inAppBrowser(null)).toBeNull();
});

it("操作履歴のすべての種類に日本語の名前がある", () => {
  const dir = "supabase/migrations/";
  const source = readdirSync(dir).map((f) => readFileSync(dir + f, "utf8")).join("\n");
  const actions = new Set([...source.matchAll(/'((?:auth|bank|collection|expense|images|ledger|member|notice|role|settings)\.[a-z_]+)'/g)].map((m) => m[1]));
  // 回数制限の名前で、操作履歴には残らないもの
  for (const limit of ["bank.save", "expense.save"]) actions.delete(limit);
  expect(actions.size).toBeGreaterThan(30);
  expect([...actions].filter((a) => !auditLabel[a])).toEqual([]);
  // log_mfa_change は 'mfa.' || 種類 で組み立てるので、種類ごとに確かめる
  const kinds = source.match(/p_kind not in \(([^)]*)\)/)?.[1].match(/'([a-z_]+)'/g)?.map((k) => `mfa.${k.slice(1, -1)}`) ?? [];
  expect(kinds).toEqual(["mfa.enroll", "mfa.remove", "mfa.reset"]);
  expect(kinds.filter((a) => !auditLabel[a])).toEqual([]);
});
