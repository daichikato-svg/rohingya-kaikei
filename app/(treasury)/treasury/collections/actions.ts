"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";
import { date, id, key, optionalText, requiredText, yen } from "@/lib/validation/fields";

const fields = {
  purposeId: id,
  activityDate: date,
  amount: yen,
  remitTo: requiredText(500, "送金先を入力してください"),
  note: optionalText(1000),
  users: z.array(z.uuid(), "対象者を1人以上選んでください").min(1, "対象者を1人以上選んでください").max(500),
};

export const createCollection = defineAction("treasurer", z.object({ ...fields, key }), async (v) => {
  const created = await rpc("create_collection", { p_purpose: v.purposeId, p_date: v.activityDate, p_amount: v.amount, p_remit_to: v.remitTo, p_note: v.note, p_users: v.users, p_key: v.key });
  return { message: "徴収依頼を作成しました", redirectTo: `/treasury/collections/${created}` };
});
export const updateCollection = defineAction("treasurer", z.object({ ...fields, id }), async (v) => {
  await rpc("update_collection", { p_id: v.id, p_purpose: v.purposeId, p_date: v.activityDate, p_amount: v.amount, p_remit_to: v.remitTo, p_note: v.note, p_users: v.users });
  return { message: "徴収依頼を更新しました", redirectTo: `/treasury/collections/${v.id}` };
});
export const deleteCollection = defineAction("treasurer", z.object({ id }), async (v) => {
  await rpc("delete_collection", { p_id: v.id });
  return { message: "徴収依頼を削除しました", redirectTo: "/treasury/collections" };
});
export const confirmPayment = defineAction("treasurer", z.object({ id }), async (v) => {
  await rpc("confirm_collection_payment", { p_id: v.id });
  return { message: "入金を確認しました" };
});
export const returnPayment = defineAction("treasurer", z.object({ id, reason: requiredText(500, "理由を入力してください") }), async (v) => {
  await rpc("return_collection_payment", { p_id: v.id, p_reason: v.reason });
  return { message: "未払いに戻しました" };
});
