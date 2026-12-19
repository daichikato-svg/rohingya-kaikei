import { NextResponse, type NextRequest } from "next/server";
import { KEIO_EMAIL } from "@/lib/auth";
import { logUnexpected } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  if (!code) {
    // 登録前フックやDBのトリガーで拒否されたときは、エラーの説明付きで戻ってくる
    const rejected = /keio\.jp|Database error saving new user/i.test(params.get("error_description") ?? "");
    return to(`/login?error=${rejected ? "domain" : params.get("error") === "access_denied" ? "cancelled" : "failed"}`);
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return to("/login?error=failed");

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
  return to("/");
}
