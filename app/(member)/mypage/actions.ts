"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { defineAction, rpc, toUserError, UserError } from "@/lib/action";
import type { ActionResult } from "@/lib/action-types";
import { getViewer, logMfaChange, noteMfaAttempt } from "@/lib/auth";
import { decryptBankAccount, encryptBankAccount, type BankAccount } from "@/lib/crypto/bank";
import { appBaseUrl } from "@/lib/env";
import { logUnexpected } from "@/lib/log";
import { sendMail } from "@/lib/mail/send";
import { MFA_COOKIE } from "@/lib/mfa-stamp";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { bankSchema } from "@/lib/validation/bank";
import { optionalText, requiredText, totpCode } from "@/lib/validation/fields";

export const updateProfile = defineAction("member", z.object({ fullName: requiredText(100, "氏名を入力してください"), grade: optionalText(20), cohort: optionalText(20) }), async (v) => {
  await rpc("update_my_profile", { p_full_name: v.fullName, p_grade: v.grade, p_cohort: v.cohort });
  return { message: "プロフィールを保存しました" };
});

export const saveBankAccount = defineAction("member", bankSchema, async (v, viewer) => {
  const { ciphertext, keyVersion } = encryptBankAccount(viewer.id, v);
  await rpc("save_my_bank_account", { p_ciphertext: ciphertext, p_key_version: keyVersion, p_last4: v.accountNumber.slice(-4) });
  return { message: "口座情報を保存しました", redirectTo: "/mypage" };
});

/** 自分の口座の全桁表示（操作履歴に残る） */
export async function revealMyBankAccount(): Promise<{ ok: true; account: BankAccount } | { ok: false; error: string }> {
  const viewer = await getViewer();
  if (!viewer || viewer === "blocked") return { ok: false, error: "ログインし直してください" };
  try {
    const [row] = await rpc("reveal_bank_account", { p_user: viewer.id });
    if (!row) return { ok: false, error: "口座が登録されていません" };
    return { ok: true, account: decryptBankAccount(viewer.id, row.ciphertext, row.key_version) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    // 鍵の設定ミスなどで復号できないとき。口座の中身は記録しない
    logUnexpected("revealMyBankAccount", e);
    return { ok: false, error: "口座情報を表示できませんでした" };
  }
}

export const requestNotifyEmail = defineAction("member", z.object({ email: z.preprocess((v) => String(v ?? "").trim(), z.email("メールアドレスを入力してください").max(254)) }), async (v, viewer) => {
  // 確認リンクに載せる URL が設定されていなければ、登録もメールもせずに止める。
  // 「時間をおいて」と案内しても直らないので、会員には連絡先を案内し、原因（変数名だけ）をサーバーの記録に残す
  let baseUrl: string;
  try {
    baseUrl = appBaseUrl();
  } catch (e) {
    console.error("notify email skipped:", e instanceof Error ? e.message : "unknown");
    throw new UserError("メールの設定に問題があるため、今は変更できません。会計担当者に連絡してください");
  }
  const token = randomBytes(32).toString("base64url");
  // トークンは会員が直接決められないよう、サーバーの鍵で登録する（会員は自分で関数を呼べない）
  const { error } = await createAdminClient().rpc("request_notify_email_change", {
    p_actor: viewer.id,
    p_email: v.email,
    p_token_hash: createHash("sha256").update(token).digest("hex"),
  });
  if (error) throw toUserError("request_notify_email_change", error);
  const link = `${baseUrl}/notify-email?token=${token}`;
  let result: "sent" | "skipped";
  try {
    // トークンをDBに残さないため、送信待ちの表を通さずに直接送る
    result = await sendMail({
      to: v.email,
      subject: "【会計局】通知先メールの確認",
      text: `このアドレスで会計局の通知を受け取るには、24時間以内に次のリンクを開いて確認してください。\n\n${link}\n\n心当たりがない場合は、このメールを無視してください。`,
    });
  } catch {
    throw new UserError("確認メールを送れませんでした。時間をおいてお試しください");
  }
  if (result === "skipped") throw new UserError("開発環境では、許可されたアドレスにだけメールを送ります");
  return { message: "確認メールを送りました。メールのリンクを開くと切り替わります" };
});
export const resetNotifyEmail = defineAction("member", z.object({}), async () => {
  await rpc("reset_my_notify_email");
  return { message: "通知先をログイン用アドレスに戻しました" };
});

export async function signOut() {
  await (await createClient()).auth.signOut({ scope: "local" });
  (await cookies()).delete(MFA_COOKIE);
  redirect("/login");
}

/** TOTP の登録を始める。登録し直しは、今の認証アプリで確認した（aal2）ときだけ許可する */
export async function startTotpEnrollment(): Promise<{ ok: true; factorId: string; qr: string; secret: string } | { ok: false; error: string }> {
  const viewer = await getViewer();
  if (!viewer || viewer === "blocked") return { ok: false, error: "ログインし直してください" };
  if (viewer.hasTotp) return { ok: false, error: "認証アプリはすでに登録されています" };
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  for (const f of data?.all ?? []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data: factor, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "認証アプリ", issuer: "会計局" });
  if (error) {
    logUnexpected("startTotpEnrollment", error);
    return { ok: false, error: "登録を始められませんでした" };
  }
  return { ok: true, factorId: factor.id, qr: factor.totp.qr_code, secret: factor.totp.secret };
}

/** 機種変更などで登録し直すために、今の登録を外す */
export async function removeTotp(form: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer || viewer === "blocked") return { ok: false, error: "ログインし直してください" };
  // 形式が違うコードは、試行回数を使わずに、Auth にも送らずに返す
  const parsed = totpCode.safeParse(form.get("code"));
  if (!parsed.success) return { ok: false, error: "6桁の数字を入力してください" };
  const code = parsed.data;
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp[0];
  if (!factor) return { ok: false, error: "認証アプリが登録されていません" };
  const limited = await noteMfaAttempt(supabase);
  if (limited) return { ok: false, error: limited };
  const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (verified.error) return { ok: false, error: "コードが違うか、期限が切れています" };
  const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
  if (error) return { ok: false, error: "登録を外せませんでした" };
  await logMfaChange(viewer.id, viewer.id, "remove");
  (await cookies()).delete(MFA_COOKIE);
  return { ok: true, message: "認証アプリの登録を外しました", redirectTo: "/mypage/mfa" };
}
