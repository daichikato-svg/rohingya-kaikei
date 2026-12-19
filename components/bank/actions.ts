"use server";

import { z } from "zod";
import { getViewer, isMfaFresh, loginExpired } from "@/lib/auth";
import { revealDecryptedBankAccount } from "@/lib/bank-reveal";
import type { BankAccount } from "@/lib/crypto/bank";

/** 会計担当者による口座の全桁表示。MFA が必要で、操作履歴に残る */
export async function revealBankAccount(userId: string): Promise<{ ok: true; account: BankAccount } | { ok: false; error: string; needMfa?: boolean; loginUrl?: string }> {
  const viewer = await getViewer();
  if (!viewer || viewer === "blocked") return loginExpired();
  if (!viewer.isTreasurer) return { ok: false, error: "この操作をする権限がありません" };
  if (!viewer.aal2 || !(await isMfaFresh())) return { ok: false, needMfa: true, error: "認証コードを入力してください" };
  if (!z.uuid().safeParse(userId).success) return { ok: false, error: "会員が見つかりません" };
  return revealDecryptedBankAccount("revealBankAccount", userId);
}
