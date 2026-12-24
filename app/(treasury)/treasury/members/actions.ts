"use server";

import { z } from "zod";
import { defineAction, rpc, UserError } from "@/lib/action";
import { logMfaChange } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { id } from "@/lib/validation/fields";

export const setMemberStatus = defineAction("treasurer", z.object({ id, status: z.enum(["active", "suspended", "withdrawn"]) }), async (v) => {
  await rpc("set_member_status", { p_user: v.id, p_status: v.status });
  return { message: { active: "利用を再開しました", suspended: "利用を停止しました", withdrawn: "退会処理をしました" }[v.status] };
});
export const setMemberRole = defineAction("admin", z.object({ id, role: z.enum(["member", "treasurer", "admin"]) }), async (v) => {
  await rpc("set_member_role", { p_user: v.id, p_role: v.role });
  return { message: "権限を変更しました" };
});

const email = z.preprocess((v) => String(v ?? "").trim().toLowerCase(), z.email("メールアドレスを入力してください").max(254));
export const setNotifyEmail = defineAction("treasurer", z.object({ id, email }), async (v) => {
  await rpc("set_member_notify_email", { p_user: v.id, p_email: v.email });
  return { message: "通知先を変更しました" };
});
export const changeLoginEmail = defineAction("admin", z.object({ id, email }), async (v) => {
  // 1) 管理者の権限と重複をDBで確認して許可を記録 → 2) Auth のアドレスを書き換える（トリガーが許可を確認し、会員情報に反映する）
  await rpc("approve_login_email_change", { p_user: v.id, p_email: v.email });
  const { error } = await createAdminClient().auth.admin.updateUserById(v.id, { email: v.email, email_confirm: true });
  if (error) throw new UserError("ログイン用アドレスを変更できませんでした。すでに使われていないか確認してください");
  return { message: "ログイン用アドレスを変更しました" };
});

/** 認証アプリをなくした会員の登録を、管理者が解除する。権限と相手は DB で確かめ、解除は Auth の管理 API で行う */
export const resetMemberMfa = defineAction("admin", z.object({ id }), async (v, viewer) => {
  await rpc("assert_can_reset_mfa", { p_user: v.id });
  const auth = createAdminClient().auth.admin.mfa;
  const { data, error } = await auth.listFactors({ userId: v.id });
  if (error) throw new UserError("認証アプリの登録を確認できませんでした。時間をおいてお試しください");
  if (!data.factors.length) throw new UserError("この会員は認証アプリを登録していません");
  for (const f of data.factors) {
    const removed = await auth.deleteFactor({ userId: v.id, id: f.id });
    if (removed.error) throw new UserError("認証アプリの登録を解除できませんでした。時間をおいてお試しください");
  }
  await logMfaChange(viewer.id, v.id, "reset");
  return { message: "認証アプリの登録を解除しました。本人に知らせました" };
});
