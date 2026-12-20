"use server";

import { cookies } from "next/headers";
import { authorize, isAuthFailure } from "@/lib/action";
import type { ActionResult } from "@/lib/action-types";
import { checkTotpCode, logMfaChange, loginExpired } from "@/lib/auth";
import { issueStamp, MFA_COOKIE, mfaCookieOptions, stampSubject } from "@/lib/mfa-stamp";
import { treasuryReturnPath } from "@/lib/treasury-path";

/** 認証コードを確認し、セッションを aal2 にする。factorId は登録の途中（未確認）のときだけ受け取る */
export async function verifyTotp(form: FormData): Promise<ActionResult> {
  const viewer = await authorize("member");
  if (isAuthFailure(viewer)) return viewer;
  const checked = await checkTotpCode(
    form.get("code"),
    async (supabase) => {
      const { data: user } = await supabase.auth.getUser();
      const factors = (user.user?.factors ?? []).filter((f) => f.factor_type === "totp");
      const requested = form.get("factorId");
      return requested ? factors.find((f) => f.id === requested) : factors.find((f) => f.status === "verified");
    },
    "認証アプリが登録されていません。マイページから登録してください",
  );
  if (!checked.ok) return { ok: false, error: checked.error };
  const { factor, supabase } = checked;
  // 登録の途中（未確認）の認証アプリを確かめたときは、登録が済んだので操作履歴に残す
  if (factor.status === "unverified") await logMfaChange(viewer.id, viewer.id, "enroll");

  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return loginExpired();
  (await cookies()).set(MFA_COOKIE, issueStamp(stampSubject(data.claims)), mfaCookieOptions);
  return { ok: true, message: "確認しました", redirectTo: treasuryReturnPath(form.get("next")) ?? "/treasury" };
}
