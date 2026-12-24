"use server";

import { z } from "zod";
import { defineAction, rpc, UserError } from "@/lib/action";
import { removeByBucket } from "@/lib/files";
import { createAdminClient } from "@/lib/supabase/admin";
import { balanceYen, checkbox, optionalId, optionalText, requiredText } from "@/lib/validation/fields";

export const setOpeningBalance = defineAction("treasurer", z.object({ year: z.coerce.number().int().min(2000).max(2200), amount: balanceYen, note: optionalText(500) }), async (v) => {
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
  const { count, failed } = await removeByBucket(createAdminClient().storage, targets, (paths) => rpc("mark_images_purged", { p_paths: paths }));
  if (failed) throw new UserError("一部の画像を削除できませんでした。もう一度お試しください");
  return { message: `${count}枚の画像を削除しました` };
});

export const archiveImages = defineAction("admin", z.object({}), async () => {
  // 対象は毎回DBで判定し直す（前年度より前で、B2 に送ったことを確かめた画像だけ）
  const targets = await rpc("list_archivable_images");
  if (!targets.length) throw new UserError("対象の画像はありません");
  const { count, failed } = await removeByBucket(createAdminClient().storage, targets, (paths) => rpc("mark_images_archived", { p_paths: paths }));
  if (failed) throw new UserError("一部の画像を保存先から外せませんでした。もう一度お試しください");
  return { message: `${count}枚の画像を保存先から外しました` };
});

export const purgeUnregisteredFiles = defineAction("admin", z.object({}), async () => {
  // 対象は毎回DBで判定し直す（画面から渡されたパスは使わない）
  const targets = await rpc("list_unregistered_files");
  if (!targets.length) throw new UserError("対象のファイルはありません");
  const { count, failed } = await removeByBucket(createAdminClient().storage, targets, (paths) => paths.length);
  // 失敗したときも、途中までに消せた件数を記録する
  await rpc("log_unregistered_files_purged", { p_count: count });
  if (failed) throw new UserError("一部のファイルを削除できませんでした。もう一度お試しください");
  return { message: `${count}件のファイルを削除しました` };
});

export const ackAppErrors = defineAction("admin", z.object({ id: optionalId }), async (v) => {
  // id がなければ、確認していないものをすべて確認済みにする。操作履歴は DB 関数が残す
  const count = await rpc("ack_app_errors", { p_ids: v.id ? [v.id] : null });
  return { message: count ? `${count}種類のエラーを確認済みにしました` : "確認していないエラーはありません" };
});
