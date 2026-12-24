import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth";
import { MFA_COOKIE } from "@/lib/mfa-stamp";
import { createClient } from "@/lib/supabase/server";

/**
 * 使えなくなった会員のセッションを消す（Server Component からは Cookie を消せないため）。
 * 外部のページからこの URL を開かせてログアウトさせられないよう、本当に使えなくなった会員のときだけ消す。
 * 普段のログアウトはマイページのボタン（Server Action）で行う。
 */
export async function GET(request: NextRequest) {
  if ((await getViewer()) !== "blocked") return NextResponse.redirect(new URL("/", request.url));
  await (await createClient()).auth.signOut({ scope: "local" });
  const response = NextResponse.redirect(new URL("/login?error=blocked", request.url));
  response.cookies.delete(MFA_COOKIE);
  return response;
}
