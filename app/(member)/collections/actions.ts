"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";
import { id, optionalText, pastDate } from "@/lib/validation/fields";

const schema = z.object({ id, paidOn: pastDate, method: z.enum(["bank", "cash", "app"], "支払い方法を選んでください"), note: optionalText(500) });

export const reportPayment = defineAction("member", schema, async (v) => {
  await rpc("report_collection_payment", { p_id: v.id, p_paid_on: v.paidOn, p_method: v.method, p_note: v.note });
  return { message: "送金を報告しました" };
});
