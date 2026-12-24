import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import { PAGE_PATH_HEADER } from "@/lib/treasury-path";
import { authCookieOptions, isStampFresh, issueStamp, MFA_COOKIE, mfaCookieOptions, stampSubject } from "@/lib/mfa-stamp";

function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  const supabase = new URL(supabaseUrl()).origin;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // グラフが要素の style 属性を使う
    `img-src 'self' blob: data: ${supabase}`,
    "worker-src 'self' blob:", // HEIC の変換（lib/upload-client.ts）
    `connect-src 'self' ${supabase}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** セッションの更新・CSP・MFA の操作時刻の延長。認可はここではなく各ページと各処理で行う */
export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce);
  const pending: { name: string; value: string; options: object }[] = [];
  const passHeaders: Record<string, string> = {};

  const supabase = createServerClient(supabaseUrl(), supabaseKey(), {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        for (const c of list) {
          request.cookies.set(c.name, c.value);
          pending.push(c);
        }
        Object.assign(passHeaders, headers);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();

  if (data?.claims) {
    const subject = stampSubject(data.claims);
    if (isStampFresh(request.cookies.get(MFA_COOKIE)?.value, subject)) {
      pending.push({ name: MFA_COOKIE, value: issueStamp(subject), options: mfaCookieOptions });
    }
  }

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  // 認証コードの入力後やログインし直したあとに元の画面へ戻すため（ブラウザから送られた同名のヘッダーは上書きする）
  headers.set(PAGE_PATH_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  for (const [k, v] of Object.entries(passHeaders)) response.headers.set(k, v);
  for (const c of pending) response.cookies.set(c.name, c.value, c.options);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
