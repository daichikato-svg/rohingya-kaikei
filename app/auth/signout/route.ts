import { NextResponse, type NextRequest } from "next/server";
import { MFA_COOKIE } from "@/lib/mfa-stamp";
import { createClient } from "@/lib/supabase/server";

/** 使えなくなった会員のセッションを消す（Server Component からは Cookie を消せないため） */
export async function GET(request: NextRequest) {
  await (await createClient()).auth.signOut({ scope: "local" });
  const reason = request.nextUrl.searchParams.get("reason") === "blocked" ? "?error=blocked" : "";
  const response = NextResponse.redirect(new URL(`/login${reason}`, request.url));
  response.cookies.delete(MFA_COOKIE);
  return response;
}
