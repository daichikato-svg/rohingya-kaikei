import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { isStampFresh, MFA_COOKIE, stampSubject } from "@/lib/mfa-stamp";
import { createClient } from "@/lib/supabase/server";
import { TREASURY_PATH_HEADER, treasuryReturnPath } from "@/lib/treasury-path";
import type { Enums } from "@/lib/supabase/database.types";

export const KEIO_EMAIL = /^[^@\s]+@keio\.jp$/i;

export type Viewer = {
  id: string;
  name: string;
  role: Enums<"app_role">;
  isTreasurer: boolean;
  isAdmin: boolean;
  aal2: boolean;
  hasTotp: boolean;
};

/**
 * ログイン中の会員。毎回 Auth サーバーに確認し、状態と権限はDBから読む（1リクエスト内だけ使い回す）。
 * "blocked" は、keio.jp 以外・利用停止・退会など、ログインはできたが使えない人。
 */
export const getViewer = cache(async (): Promise<Viewer | "blocked" | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return null;
  if (!user.email || !KEIO_EMAIL.test(user.email) || !user.email_confirmed_at) return "blocked";

  const [profile, role, aal] = await Promise.all([
    supabase.from("profiles").select("full_name, status").eq("id", user.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (profile.error || role.error) throw new Error("会員情報を読み込めませんでした");
  if (profile.data?.status !== "active" || !role.data) return "blocked";

  return {
    id: user.id,
    name: profile.data.full_name,
    role: role.data.role,
    isTreasurer: role.data.role !== "member",
    isAdmin: role.data.role === "admin",
    aal2: aal.data?.currentLevel === "aal2",
    hasTotp: (user.factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified"),
  };
});

export async function requireMember(): Promise<Viewer> {
  const viewer = await getViewer();
  if (viewer === null) redirect("/login");
  if (viewer === "blocked") redirect("/auth/signout?reason=blocked");
  return viewer;
}

/** 会計管理画面。会計担当者・管理者で、MFA を通したセッションだけが入れる */
export async function requireTreasurer(): Promise<Viewer> {
  const viewer = await requireMember();
  if (!viewer.isTreasurer) redirect("/");
  if (!viewer.aal2) {
    if (!viewer.hasTotp) redirect("/mypage/mfa");
    const back = treasuryReturnPath((await headers()).get(TREASURY_PATH_HEADER));
    redirect(back && back !== "/treasury" ? `/mfa?next=${encodeURIComponent(back)}` : "/mfa");
  }
  return viewer;
}

export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireTreasurer();
  if (!viewer.isAdmin) redirect("/treasury");
  return viewer;
}

/** 30分以内に操作していて、TOTP の再入力がいらないか */
export async function isMfaFresh(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return false;
  return isStampFresh((await cookies()).get(MFA_COOKIE)?.value, stampSubject(data.claims));
}

/**
 * 認証コードを確かめる前に呼び、会員ごとの回数（15分で10回）を数える。
 * Supabase Auth の回数制限は IP ごとで、本番ではすべて同じサーバーから届くため。上限を超えたら案内文を返す
 */
export async function noteMfaAttempt(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string | null> {
  const { error } = await supabase.rpc("note_mfa_attempt");
  if (!error) return null;
  if (error.code === "P0001") return error.message;
  console.error(`rpc note_mfa_attempt failed: ${error.code}`);
  return "認証コードを確認できませんでした。もう一度お試しください";
}
