"use server";

import { z } from "zod";
import { defineAction, rpc, UserError } from "@/lib/action";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkbox, optionalId, optionalText, requiredText } from "@/lib/validation/fields";

const balance = z.preprocess((v) => String(v ?? "").replace(/[,，\s]/g, ""), z.string().regex(/^\d{1,9}$/, "0円以上の整数で入力してください").transform(Number));
export const setOpeningBalance = defineAction("treasurer", z.object({ year: z.coerce.number().int().min(2000).max(2200), amount: balance, note: optionalText(500) }), async (v) => {
  await rpc("set_opening_balance", { p_year: v.year, p_amount: v.amount, p_note: v.note });
  return { message: `${v.year}年度の期首残高を登録しました` };
});
export const updateSettings = defineAction("admin", z.object({ allowSelfApproval: checkbox, startMonth: z.coerce.number().int().min(1).max(12) }), async (v) => {
  await rpc("update_settings", { p_allow_self_approval: v.allowSelfApproval, p_start_month: v.startMonth });
  return { message: "設定を保存しました" };
});
export const saveCategory = defineAction("admin", z.object({ id: optionalId, kind: z.enum(["expense_type", "income", "manual_expense", "collection_purpose"]), name: requiredText(50, "名前を入力してください"), requiresProject: checkbox, isActive: checkbox }), async (v) => {
  await rpc("save_category", { p_id: v.id, p_kind: v.kind, p_name: v.name, p_requires_project: v.requiresProject, p_is_active: v.isActive });
  return { message: v.id ? "区分を更新しました" : "区分を追加しました" };
});

export const purgeImages = defineAction("admin", z.object({}), async () => {
  // 対象は毎回DBで判定し直す（画面から渡されたパスは使わない）
  const targets = await rpc("list_expired_images");
  if (!targets.length) throw new UserError("対象の画像はありません");
  const storage = createAdminClient().storage;
  let count = 0;
  for (const bucket of new Set(targets.map((t) => t.bucket))) {
    const paths = targets.filter((t) => t.bucket === bucket).map((t) => t.path);
    const { error } = await storage.from(bucket).remove(paths);
    if (error) throw new UserError("一部の画像を削除できませんでした。もう一度お試しください");
    count += await rpc("mark_images_purged", { p_paths: paths });
  }
  return { message: `${count}枚の画像を削除しました` };
});

export const purgeUnregisteredFiles = defineAction("admin", z.object({}), async () => {
  // 対象は毎回DBで判定し直す（画面から渡されたパスは使わない）
  const targets = await rpc("list_unregistered_files");
  if (!targets.length) throw new UserError("対象のファイルはありません");
  const storage = createAdminClient().storage;
  let count = 0;
  for (const bucket of new Set(targets.map((t) => t.bucket))) {
    const paths = targets.filter((t) => t.bucket === bucket).map((t) => t.path);
    const { error } = await storage.from(bucket).remove(paths);
    if (error) {
      await rpc("log_unregistered_files_purged", { p_count: count });
      throw new UserError("一部のファイルを削除できませんでした。もう一度お試しください");
    }
    count += paths.length;
  }
  await rpc("log_unregistered_files_purged", { p_count: count });
  return { message: `${count}件のファイルを削除しました` };
});
