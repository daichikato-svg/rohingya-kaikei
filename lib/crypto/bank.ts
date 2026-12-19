import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export type BankAccount = {
  bankName: string;
  branchName: string;
  accountType: string;
  accountNumber: string;
  accountHolder: string;
};

function loadKey(version: number): Buffer {
  let keys: Record<string, string>;
  try {
    keys = JSON.parse(process.env.BANK_ENCRYPTION_KEYS ?? "");
  } catch {
    throw new Error("BANK_ENCRYPTION_KEYS が設定されていないか、JSON として読めません");
  }
  const key = Buffer.from(keys[String(version)] ?? "", "base64");
  if (key.length !== 32) throw new Error(`口座暗号化鍵（バージョン ${version}）がないか、32バイトではありません`);
  return key;
}

// 本人のIDを認証データに含め、暗号文を別の会員の行に移しても復号できないようにする
const aad = (userId: string, version: number) => Buffer.from(`kaikei:bank:v${version}:${userId}`);

/** AES-256-GCM。形式は base64( IV 12バイト | 認証タグ 16バイト | 暗号文 ) */
export function encryptBankAccount(userId: string, account: BankAccount) {
  const version = Number(process.env.BANK_ENCRYPTION_ACTIVE_VERSION || "1");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", loadKey(version), iv);
  cipher.setAAD(aad(userId, version));
  const body = Buffer.concat([cipher.update(JSON.stringify(account), "utf8"), cipher.final()]);
  return { ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64"), keyVersion: version };
}

export function decryptBankAccount(userId: string, ciphertext: string, version: number): BankAccount {
  const raw = Buffer.from(ciphertext, "base64");
  const decipher = createDecipheriv("aes-256-gcm", loadKey(version), raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(aad(userId, version));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
}

/**
 * 本人が口座情報を変更するときの初期値。口座番号は画面に出さないので返さない（末尾4桁だけ返す）。
 * 本人の分だけを読む。userId は必ずサーバーで確かめたログイン中の会員（getViewer）を渡すこと
 */
export async function getMyBankAccountForEdit(userId: string): Promise<(Omit<BankAccount, "accountNumber"> & { last4: string }) | null> {
  const { data, error } = await createAdminClient().from("bank_accounts").select("ciphertext, key_version, account_last4").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`query failed: ${error.code}`);
  if (!data) return null;
  const a = decryptBankAccount(userId, data.ciphertext, data.key_version);
  return { bankName: a.bankName, branchName: a.branchName, accountType: a.accountType, accountHolder: a.accountHolder, last4: data.account_last4 };
}
