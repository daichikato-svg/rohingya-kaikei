import { internalLink } from "@/lib/internal-link";
import { authCookieOptions } from "@/lib/mfa-stamp";

/**
 * ログインのあとに戻る画面。ログインが切れていたときや、メールのリンクから開いたときに、元の画面へ戻すため。
 * 別のサイトへ移されないよう、サイト内のパスだけを受け付ける。
 */
export const RETURN_COOKIE = "kaikei_return";

/** ログインを始めるときに入れ、/auth/callback で1回だけ読んで消す。Google の画面で迷っても足りるよう10分 */
export const returnCookieOptions = { httpOnly: true, sameSite: "lax", secure: authCookieOptions.secure, path: "/auth/callback", maxAge: 10 * 60 } as const;

// ログインやコードの確認の途中の画面、確認用トークンを含む画面には戻さない
const EXCLUDED = /^\/(?:login|auth|mfa|notify-email)(?:[/?]|$)/;

/**
 * 戻り先として使えるパスか。/ で始まり、区切りは英数字・-・_ だけ。// や \ や : や制御文字は受け付けない。
 * 形を確かめたうえで、解析した結果が同じサイトかも確かめる
 */
export function returnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  if (!/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?(?:\?[A-Za-z0-9_=&%.+-]*)?$/.test(value)) return null;
  if (value === "/" || value.startsWith("/?") || EXCLUDED.test(value)) return null;
  const base = "https://kaikei.invalid";
  const url = internalLink(value, base);
  return url && url.pathname + url.search === value ? value : null;
}

/** ログインの画面の URL。戻り先が使えないときは付けない */
export function loginUrl(next: unknown) {
  const path = returnPath(next);
  return path ? `/login?next=${encodeURIComponent(path)}` : "/login";
}
