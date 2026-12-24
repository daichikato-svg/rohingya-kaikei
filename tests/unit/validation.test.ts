import { afterEach, describe, expect, it, vi } from "vitest";
import { bankSchema } from "@/lib/validation/bank";
import { balanceYen, checkbox, date, optionalDate, optionalId, optionalText, pastDate, requiredText, revision, yen } from "@/lib/validation/fields";

afterEach(() => void vi.useRealTimers());
const message = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0].message;

describe("日付", () => {
  it("実在しない日付を拒否する", () => {
    expect(date.safeParse("2028-02-29").success).toBe(true);
    for (const bad of ["2026-02-29", "2026-13-01", "2026/01/01", "", "2026-1-1"]) expect(date.safeParse(bad).success, bad).toBe(false);
  });
  it("未来の日付を、日本時間で判定して拒否する", () => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-17T15:00:00Z"); // 日本時間の12月18日 0時
    expect(pastDate.safeParse("2026-12-18").success).toBe(true);
    expect(message(pastDate.safeParse("2026-12-19"))).toBe("今日までの日付を入力してください");
  });
  it("空の日付は null", () => expect(optionalDate.parse("")).toBeNull());
});

describe("文字", () => {
  it("前後の空白を除き、空と長すぎる入力を拒否する", () => {
    const name = requiredText(5, "氏名を入力してください");
    expect(name.parse("  花子 ")).toBe("花子");
    for (const bad of ["", "   ", null, undefined]) expect(message(name.safeParse(bad))).toBe("氏名を入力してください");
    expect(message(name.safeParse("123456"))).toBe("5文字以内で入力してください");
  });
  it("任意の項目は、空なら null", () => {
    expect([optionalText(5).parse(" "), optionalText(5).parse(" a "), optionalId.parse("")]).toEqual([null, "a", null]);
    expect(optionalId.safeParse("1 or 1=1").success).toBe(false);
  });
  it("ファイルが送られても文字として扱わない", () => expect(requiredText(5).safeParse(new File(["x"], "x")).success).toBe(false));
  it("チェックボックス", () => expect(["on", "true", "false", undefined, null].map((v) => checkbox.parse(v))).toEqual([true, true, false, false, false]));
});

describe("金額の上限と下限", () => {
  it.each([["1", 1], ["99,999,999", 99_999_999], [" 500 ", 500], ["１０００", 1000]])("%s → %i", (input, expected) => expect(yen.parse(input)).toBe(expected));
  it.each([["0", "1円以上で入力してください"], ["100000000", "金額が大きすぎます"], ["12.5", "金額を整数で入力してください"], ["99999999999999999999", "金額が大きすぎます"]])("%s は拒否", (input, expected) => expect(message(yen.safeParse(input))).toBe(expected));
});

describe("口座", () => {
  const ok = { bankName: "架空銀行", branchName: "三田支店", accountType: "普通", accountNumber: "1234567", accountHolder: "カクウ" };
  it("7桁と8桁（ゆうちょ）の番号だけを受け付ける", () => {
    for (const n of ["0001234", "1234567", "12345678"]) expect(bankSchema.parse({ ...ok, accountNumber: n }).accountNumber).toBe(n);
    // 4〜6桁は、平文で残す末尾4桁が口座番号のほとんど（または全部）になるので受け付けない
    for (const n of ["1234", "123456", "123456789", "", "12a4567"]) expect(bankSchema.safeParse({ ...ok, accountNumber: n }).success, n).toBe(false);
  });
  it("決まった預金種別だけ", () => expect(message(bankSchema.safeParse({ ...ok, accountType: "定期" }))).toBe("預金種別を選んでください"));
});

it("期首残高は0円から受け付け、全角数字とカンマも読める", () => {
  expect(["0", "１００，０００", "999,999,999"].map((v) => balanceYen.parse(v))).toEqual([0, 100000, 999999999]);
  for (const bad of ["-1", "1.5", "1000000000", "", "abc"]) expect(balanceYen.safeParse(bad).success, bad).toBe(false);
});

describe("版番号（隠し項目）", () => {
  it("数字だけを受け付け、空や数字以外は null にする", () => {
    expect(revision.parse("3")).toBe(3);
    expect(revision.parse("0")).toBe(0);
    for (const bad of ["", "abc", "-1", "1.5", undefined]) expect(revision.parse(bad), String(bad)).toBeNull();
  });
});
