"use server";

import { z } from "zod";
import { defineAction, rpc, UserError } from "@/lib/action";
import { id, key, optionalText, pastDate, requiredText, revision, yen } from "@/lib/validation/fields";

const reason = requiredText(500, "理由を入力してください");

export const reviewExpense = defineAction("treasurer", z.object({ id }), async (v) => {
  await rpc("review_expense", { p_id: v.id });
  return { message: "確認中にしました" };
});
export const approveExpense = defineAction("treasurer", z.object({ id, amount: yen, reason: optionalText(500), revision }), async (v) => {
  // 画面の版番号が届いていないときは、「申請内容が変更されています」と誤解させずに読み込み直しを案内する
  if (v.revision === null) throw new UserError("画面を読み込み直してから、もう一度承認してください");
  await rpc("approve_expense", { p_id: v.id, p_amount: v.amount, p_reason: v.reason, p_revision: v.revision });
  return { message: "承認しました" };
});
export const returnExpense = defineAction("treasurer", z.object({ id, reason }), async (v) => {
  await rpc("return_expense", { p_id: v.id, p_reason: v.reason });
  return { message: "差し戻しました" };
});
export const deleteExpense = defineAction("treasurer", z.object({ id, reason }), async (v) => {
  await rpc("delete_expense", { p_id: v.id, p_reason: v.reason });
  return { message: "申請を削除しました", redirectTo: "/treasury/expenses" };
});
export const changeApprovedAmount = defineAction("treasurer", z.object({ id, amount: yen, reason }), async (v) => {
  await rpc("change_approved_amount", { p_id: v.id, p_amount: v.amount, p_reason: v.reason });
  return { message: "承認額を変更しました" };
});
export const recordPayment = defineAction("treasurer", z.object({ id, paidOn: pastDate, amount: yen, key }), async (v) => {
  await rpc("record_expense_payment", { p_id: v.id, p_paid_on: v.paidOn, p_amount: v.amount, p_key: v.key });
  return { message: "振込を記録しました" };
});
