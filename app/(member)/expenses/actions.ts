"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";
import { id, optionalDate, optionalId, optionalText, optionalYen } from "@/lib/validation/fields";

const schema = z.object({
  id: optionalId,
  typeId: id,
  usedOn: optionalDate,
  project: optionalText(100),
  content: optionalText(500),
  amount: optionalYen,
  note: optionalText(1000),
});

/** 下書きとして保存する（申請済みのものは、内容を直して保存する）。必須項目は提出時にDBで確認する */
export const saveExpense = defineAction("member", schema, async (v) => {
  const saved = await rpc("save_expense", { p_id: v.id, p_type: v.typeId, p_used_on: v.usedOn, p_project: v.project, p_content: v.content, p_amount: v.amount, p_note: v.note });
  return { id: saved };
});

const onlyId = z.object({ id });
export const submitExpense = defineAction("member", onlyId, async (v) => {
  await rpc("submit_expense", { p_id: v.id });
});
export const withdrawExpense = defineAction("member", onlyId, async (v) => {
  await rpc("withdraw_expense", { p_id: v.id });
  return { message: "取り下げました" };
});
export const removeReceipt = defineAction("member", onlyId, async (v) => {
  await rpc("remove_receipt", { p_id: v.id });
});
