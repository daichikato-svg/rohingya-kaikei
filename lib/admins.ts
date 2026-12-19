import "server-only";
import { logUnexpected } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";

/** 管理者は何人でもよいが、認証アプリをなくしたときに解除し合えるよう、この人数以上を勧める */
export const RECOMMENDED_ADMINS = 2;

/** 利用中の管理者の数。停止中・退会した管理者は数えない（DB の private.assert_not_last_admin と同じ数え方）。読めなかったときは null */
export async function countActiveAdmins(): Promise<number | null> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("profiles")
    .select("id, user_roles!user_roles_user_id_fkey!inner(role)", { count: "exact", head: true })
    .eq("status", "active")
    .eq("user_roles.role", "admin");
  if (error || count === null) {
    logUnexpected("countActiveAdmins", error);
    return null;
  }
  return count;
}

/** 管理者が足りないか。数が分からないときは、出し過ぎないよう注意を出さない（DB の保護はそのまま効く） */
export function isAdminShortage(count: number | null): count is number {
  return count !== null && count < RECOMMENDED_ADMINS;
}

/**
 * この会員が「最後の管理者」か。最後の管理者は、権限を下げることも、停止・退会させることもできない。
 * 数が分からないときは false にして画面の操作を残す（DB 関数が最後の管理者を止める）
 */
export function isLastAdmin(member: { role: string; status: string }, count: number | null): boolean {
  return member.role === "admin" && member.status === "active" && count !== null && count <= 1;
}
