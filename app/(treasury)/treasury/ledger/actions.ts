"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { id, key, optionalText, pastDate, requiredText, yen } from "@/lib/validation/fields";

const entry = z.object({ direction: z.enum(["income", "expense"]), categoryId: id, title: requiredText(100, "詳細名を入力してください"), date: pastDate, amount: yen, note: optionalText(1000), key });
const reason = requiredText(500, "理由を入力してください");

export const createEntry = defineAction("treasurer", entry, async (v) => {
  const recordId = await rpc("create_manual_entry", { p_direction: v.direction, p_category: v.categoryId, p_title: v.title, p_date: v.date, p_amount: v.amount, p_note: v.note, p_key: v.key });
  if (v.direction === "income") return { message: "収入を登録しました", redirectTo: "/treasury/ledger" };
  // 支出は続けて領収書を添付できるよう、その取引の詳細画面を開く
  const supabase = await createClient();
  const { data } = await supabase.from("accounting_transactions").select("id").eq("manual_expense_id", recordId).eq("source", "manual_expense").maybeSingle();
  return { message: "支出を登録しました。領収書を添付できます", redirectTo: data ? `/treasury/ledger/${data.id}` : "/treasury/ledger" };
});
export const reverseTransaction = defineAction("treasurer", z.object({ id, reason }), async (v) => {
  await rpc("reverse_transaction", { p_id: v.id, p_reason: v.reason });
  return { message: "取引を取り消しました" };
});
export const correctTransaction = defineAction("treasurer", z.object({ id, amount: yen, reason }), async (v) => {
  await rpc("correct_transaction", { p_id: v.id, p_amount: v.amount, p_reason: v.reason });
  return { message: "取引を訂正しました", redirectTo: "/treasury/ledger" };
});
