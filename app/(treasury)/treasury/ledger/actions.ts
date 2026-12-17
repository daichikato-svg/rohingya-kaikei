"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";
import { id, key, optionalText, pastDate, requiredText, yen } from "@/lib/validation/fields";

const entry = z.object({ direction: z.enum(["income", "expense"]), categoryId: id, title: requiredText(100, "詳細名を入力してください"), date: pastDate, amount: yen, note: optionalText(1000), key });
const reason = requiredText(500, "理由を入力してください");

export const createEntry = defineAction("treasurer", entry, async (v) => {
  await rpc("create_manual_entry", { p_direction: v.direction, p_category: v.categoryId, p_title: v.title, p_date: v.date, p_amount: v.amount, p_note: v.note, p_key: v.key });
  return { message: v.direction === "income" ? "収入を登録しました" : "支出を登録しました", redirectTo: "/treasury/ledger" };
});
export const reverseTransaction = defineAction("treasurer", z.object({ id, reason }), async (v) => {
  await rpc("reverse_transaction", { p_id: v.id, p_reason: v.reason });
  return { message: "取引を取り消しました" };
});
export const correctTransaction = defineAction("treasurer", z.object({ id, amount: yen, reason }), async (v) => {
  await rpc("correct_transaction", { p_id: v.id, p_amount: v.amount, p_reason: v.reason });
  return { message: "取引を訂正しました", redirectTo: "/treasury/ledger" };
});
