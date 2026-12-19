import { NextResponse, type NextRequest } from "next/server";
import { KEIO_EMAIL } from "@/lib/auth";
import { internalLink } from "@/lib/internal-link";
import { logUnexpected } from "@/lib/log";
import { RETURN_COOKIE, returnCookieOptions, returnPath } from "@/lib/return-path";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  // ログインの前に開いていた画面（app/(auth)/login/actions.ts が入れる）。1回だけ使い、どの結果でも消す
  const back = returnPath(request.cookies.get(RETURN_COOKIE)?.value);
  const to = (path: string) => {
    const response = NextResponse.redirect(internalLink(path, request.url) ?? new URL("/", request.url));
    response.cookies.delete({ name: RETURN_COOKIE, path: returnCookieOptions.path });
    return response;
  };
  // 中止や失敗のあとにやり直したときも、元の画面に戻れるようにする
  const retry = (reason: string) => to(`/login?error=${reason}${back ? `&next=${encodeURIComponent(back)}` : ""}`);
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  if (!code) {
    // 登録前フックやDBのトリガーで拒否されたときは、エラーの説明付きで戻ってくる
    const rejected = /keio\.jp|Database error saving new user/i.test(params.get("error_description") ?? "");
    return rejected ? to("/login?error=domain") : retry(params.get("error") === "access_denied" ? "cancelled" : "failed");
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return retry("failed");

  // ドメインと状態をサーバー側でもう一度確認し、使えない人はその場でログアウトさせる
  if (!data.user.email || !KEIO_EMAIL.test(data.user.email) || !data.user.email_confirmed_at) {
    await supabase.auth.signOut();
    return to("/login?error=domain");
  }
  const { error: blocked } = await supabase.rpc("log_login");
  if (blocked?.code === "42501") {
    await supabase.auth.signOut();
    return to("/login?error=blocked");
  }
  // 記録に失敗してもログインは続ける（操作履歴の「ログイン」が抜けたことは、サーバーの記録で分かるようにする）
  if (blocked) logUnexpected("log_login", blocked);
  // 会計管理画面のときは、移った先で requireTreasurer が認証コードの画面（戻り先付き）へ案内する
  return to(back ?? "/");
}
