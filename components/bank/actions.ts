"use server";

import { z } from "zod";
import { authorize, isAuthFailure } from "@/lib/action";
import { revealDecryptedBankAccount } from "@/lib/bank-reveal";
import type { BankAccount } from "@/lib/crypto/bank";

/** 会計担当者による口座の全桁表示。MFA が必要で、操作履歴に残る */
export async function revealBankAccount(userId: string): Promise<{ ok: true; account: BankAccount } | { ok: false; error: string; needMfa?: boolean; loginUrl?: string }> {
  const viewer = await authorize("treasurer");
  if (isAuthFailure(viewer)) return viewer;
  if (!z.uuid().safeParse(userId).success) return { ok: false, error: "会員が見つかりません" };
  return revealDecryptedBankAccount("revealBankAccount", userId);
}
