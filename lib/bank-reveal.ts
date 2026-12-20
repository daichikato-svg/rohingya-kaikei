import "server-only";
import { rpc, UserError } from "@/lib/action";
import { decryptBankAccount, type BankAccount } from "@/lib/crypto/bank";
import { logUnexpected } from "@/lib/log";

/**
 * 口座の全桁表示の本体。reveal_bank_account（操作履歴に残る）で暗号文を受け取り、復号して返す。
 * 本人確認・権限・MFA の確認は呼び出し側で済ませてから呼ぶこと。
 * 想定外のエラー（鍵の設定ミスなど）は where の名前で記録する。口座の中身は記録しない
 */
export async function revealDecryptedBankAccount(where: string, userId: string): Promise<{ ok: true; account: BankAccount } | { ok: false; error: string }> {
  try {
    const [row] = await rpc("reveal_bank_account", { p_user: userId });
    if (!row) return { ok: false, error: "口座が登録されていません" };
    return { ok: true, account: decryptBankAccount(userId, row.ciphertext, row.key_version) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    logUnexpected(where, e);
    return { ok: false, error: "口座情報を表示できませんでした" };
  }
}
