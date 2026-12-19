import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { flushOutbox } from "@/lib/mail/outbox";
import { isStampFresh, MFA_COOKIE, stampSubject } from "@/lib/mfa-stamp";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginUrl } from "@/lib/return-path";
import { createClient } from "@/lib/supabase/server";
import { PAGE_PATH_HEADER, treasuryReturnPath } from "@/lib/treasury-path";
import type { Enums } from "@/lib/supabase/database.types";
import { totpCode } from "@/lib/validation/fields";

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
  // ログインのあと、開こうとしていた画面に戻す（パスは proxy.ts が入れたもの）
  if (viewer === null) redirect(loginUrl((await headers()).get(PAGE_PATH_HEADER)));
  if (viewer === "blocked") redirect("/auth/signout?reason=blocked");
  return viewer;
}

/**
 * 操作の途中でログインが切れていたときの結果。ログインの画面へのリンク（ログインのあと今の画面に戻る）を付ける。
 * 利用停止などの人も、ログインし直せば理由が表示される
 */
export async function loginExpired(): Promise<{ ok: false; error: string; loginUrl: string }> {
  return { ok: false, error: "ログインが切れています。ログインし直してください", loginUrl: loginUrl((await headers()).get(PAGE_PATH_HEADER)) };
}

/** 会計管理画面。会計担当者・管理者で、MFA を通したセッションだけが入れる */
export async function requireTreasurer(): Promise<Viewer> {
  const viewer = await requireMember();
  if (!viewer.isTreasurer) redirect("/");
  if (!viewer.aal2) {
    if (!viewer.hasTotp) redirect("/mypage/mfa");
    const back = treasuryReturnPath((await headers()).get(PAGE_PATH_HEADER));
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

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * 認証コードを確かめる流れ（形の確認 → 認証アプリを探す → 回数の記録 → Auth への確認）。この順番を変えないこと。
 * 形が違うコードは、回数を使わずに、Auth にも送らずに返す。認証アプリの探し方と、見つからないときの文言は呼び出し側が決める。
 * 確かめられたら、見つけた認証アプリと、そのあとの処理に使うクライアントを返す
 */
export async function checkTotpCode<F extends { id: string }>(
  rawCode: FormDataEntryValue | null,
  findFactor: (supabase: ServerClient) => Promise<F | undefined>,
  notFoundError: string,
): Promise<{ ok: true; factor: F; supabase: ServerClient } | { ok: false; error: string }> {
  const parsed = totpCode.safeParse(rawCode);
  if (!parsed.success) return { ok: false, error: "6桁の数字を入力してください" };
  const code = parsed.data;

  const supabase = await createClient();
  const factor = await findFactor(supabase);
  if (!factor) return { ok: false, error: notFoundError };

  const limited = await noteMfaAttempt(supabase);
  if (limited) return { ok: false, error: limited };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { ok: false, error: "コードが違うか、期限が切れています" };
  return { ok: true, factor, supabase };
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

/**
 * 認証アプリの登録・削除・管理者による解除を、Supabase Auth で済ませたあとに操作履歴へ残す（削除と解除は本人にメールも送る）。
 * 会員が偽の記録を書けないよう、DB の関数はサーバー（service_role）だけが呼べる。記録に失敗しても、済んだ操作は取り消さない
 */
export async function logMfaChange(actor: string, user: string, kind: "enroll" | "remove" | "reset") {
  const { error } = await createAdminClient().rpc("log_mfa_change", { p_actor: actor, p_user: user, p_kind: kind });
  if (error) console.error(`rpc log_mfa_change failed: ${error.code}`);
  else after(flushOutbox);
}
