import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptBankAccount, encryptBankAccount } from "@/lib/crypto/bank";
import { safeFileName, sniffType } from "@/lib/files";
import { addMonths, isMonth, yenText } from "@/lib/format";
import { isAllowedRecipient, isSingleAddress, sendMail } from "@/lib/mail/send";
import { isStampFresh, issueStamp, MFA_IDLE_MS } from "@/lib/mfa-stamp";
import { bankSchema } from "@/lib/validation/bank";
import { optionalYen, yen } from "@/lib/validation/fields";

const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");
beforeEach(() => {
  vi.stubEnv("BANK_ENCRYPTION_KEYS", JSON.stringify({ 1: k1 }));
  vi.stubEnv("BANK_ENCRYPTION_ACTIVE_VERSION", "1");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test");
});
afterEach(() => vi.unstubAllEnvs());

const account = { bankName: "架空銀行", branchName: "三田支店", accountType: "普通", accountNumber: "1234567", accountHolder: "カクウ ハナコ" };

describe("口座情報の暗号化", () => {
  it("復号すると元に戻り、暗号文に平文が含まれない", () => {
    const { ciphertext, keyVersion } = encryptBankAccount("u1", account);
    expect(Buffer.from(ciphertext, "base64").toString("latin1")).not.toContain("1234567");
    expect(decryptBankAccount("u1", ciphertext, keyVersion)).toEqual(account);
    expect(encryptBankAccount("u1", account).ciphertext).not.toBe(ciphertext);
  });
  it("改ざん・別の会員の行への差し替えは復号できない", () => {
    const { ciphertext } = encryptBankAccount("u1", account);
    const raw = Buffer.from(ciphertext, "base64");
    raw[raw.length - 1] ^= 1;
    expect(() => decryptBankAccount("u1", raw.toString("base64"), 1)).toThrow();
    expect(() => decryptBankAccount("u2", ciphertext, 1)).toThrow();
  });
  it("鍵を入れ替えても、古いバージョンの暗号文を読める", () => {
    const old = encryptBankAccount("u1", account);
    vi.stubEnv("BANK_ENCRYPTION_KEYS", JSON.stringify({ 1: k1, 2: k2 }));
    vi.stubEnv("BANK_ENCRYPTION_ACTIVE_VERSION", "2");
    expect(encryptBankAccount("u1", account).keyVersion).toBe(2);
    expect(decryptBankAccount("u1", old.ciphertext, old.keyVersion)).toEqual(account);
  });
});

describe("MFA の操作時刻", () => {
  it("30分で切れ、別のセッションや改ざんは無効", () => {
    const now = 1_800_000_000_000;
    const stamp = issueStamp("u1:s1", now);
    expect(isStampFresh(stamp, "u1:s1", now + MFA_IDLE_MS - 1)).toBe(true);
    expect(isStampFresh(stamp, "u1:s1", now + MFA_IDLE_MS)).toBe(false);
    expect(isStampFresh(stamp, "u1:s2", now)).toBe(false);
    expect(isStampFresh(stamp.replace(String(now), String(now + 1)), "u1:s1", now + 1)).toBe(false);
    expect(isStampFresh("", "u1:s1", now)).toBe(false);
    expect(isStampFresh("x", "u1:s1", now)).toBe(false);
  });
});

describe("入力検証", () => {
  it("金額は整数の円だけ", () => {
    expect(yen.parse("１，２３４")).toBe(1234);
    for (const bad of ["0", "-1", "1.5", "", "abc", "1e3", "100000000"]) expect(yen.safeParse(bad).success, bad).toBe(false);
    expect(optionalYen.parse("")).toBeNull();
  });
  it("口座番号は数字だけ", () => {
    expect(bankSchema.parse({ ...account, accountNumber: "１２３４５６７" }).accountNumber).toBe("1234567");
    expect(bankSchema.safeParse({ ...account, accountNumber: "12-34" }).success).toBe(false);
  });
});

describe("ファイル", () => {
  it("中身から形式を判定する", () => {
    expect(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffType(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });
  it("ファイル名を安全にする", () => {
    expect(safeFileName("../../etc/<領収書>.php", "image/png")).toBe("______etc__領収書_.png");
    expect(safeFileName(".png", "image/png")).toBe("file.png");
  });
});

describe("メール", () => {
  it("本番以外では許可したアドレスにだけ送る", async () => {
    vi.stubEnv("DEV_MAIL_ALLOWLIST", "dev@example.com, Two@example.com");
    for (const env of ["development", ""]) {
      vi.stubEnv("APP_ENV", env);
      expect(isAllowedRecipient("member@keio.jp")).toBe(false);
      expect(isAllowedRecipient("two@example.com")).toBe(true);
      expect(await sendMail({ to: "member@keio.jp", subject: "", text: "" })).toBe("skipped");
    }
    vi.stubEnv("APP_ENV", "production");
    expect(isAllowedRecipient("member@keio.jp")).toBe(true);
  });

  it("宛先が1件のアドレスでなければ送らない", async () => {
    expect(isSingleAddress("member@keio.jp")).toBe(true);
    for (const bad of ["a@keio.jp, b@keio.jp", "a@keio.jp;b@keio.jp", "名前 <a@keio.jp>", "a@keio.jp\nBcc: b@keio.jp", "", "a@keio", "a@b@keio.jp"]) expect(isSingleAddress(bad), bad).toBe(false);
    vi.stubEnv("APP_ENV", "production");
    await expect(sendMail({ to: "a@keio.jp, b@keio.jp", subject: "", text: "" })).rejects.toThrow("宛先の形式");
  });

  it("手元用のメールサーバーの設定は、本番では無視する", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("LOCAL_SMTP_PORT", "54325");
    vi.stubEnv("GMAIL_USER", "");
    await expect(sendMail({ to: "member@keio.jp", subject: "", text: "" })).rejects.toThrow("GMAIL_USER");
  });
});

it("月の計算と表示", () => {
  expect([addMonths("2026-01", -1), addMonths("2026-12", 1), addMonths("2026-03", 25)]).toEqual(["2025-12", "2027-01", "2028-04"]);
  expect(isMonth("2026-13")).toBe(false);
  expect(yenText(-1234)).toBe("−1,234円");
});
