"use server";

import { z } from "zod";
import { authorize, isAuthFailure, rpc, UserError } from "@/lib/action";
import { decryptBankAccount, type BankAccount } from "@/lib/crypto/bank";

/** 会計担当者による口座の全桁表示。MFA が必要で、操作履歴に残る */
export async function revealBankAccount(userId: string): Promise<{ ok: true; account: BankAccount } | { ok: false; error: string; needMfa?: boolean; loginUrl?: string }> {
  const viewer = await authorize("treasurer");
  if (isAuthFailure(viewer)) return viewer;
  if (!z.uuid().safeParse(userId).success) return { ok: false, error: "会員が見つかりません" };
  try {
    const [row] = await rpc("reveal_bank_account", { p_user: userId });
    if (!row) return { ok: false, error: "口座が登録されていません" };
    return { ok: true, account: decryptBankAccount(userId, row.ciphertext, row.key_version) };
  } catch (e) {
    return { ok: false, error: e instanceof UserError ? e.message : "口座情報を表示できませんでした" };
  }
}
