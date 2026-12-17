import { z } from "zod";
import { requiredText } from "./fields";

export const ACCOUNT_TYPES = ["普通", "当座", "貯蓄"] as const;

export const bankSchema = z.object({
  bankName: requiredText(50, "金融機関名を入力してください"),
  branchName: requiredText(50, "支店名を入力してください"),
  accountType: z.enum(ACCOUNT_TYPES, "預金種別を選んでください"),
  accountNumber: z.preprocess(
    (v) => String(v ?? "").trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)),
    z.string().regex(/^\d{4,8}$/, "口座番号を数字で入力してください"),
  ),
  accountHolder: requiredText(60, "口座名義を入力してください"),
});
