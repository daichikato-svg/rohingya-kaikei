import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// 「最後に操作した時刻」を署名付き Cookie で持ち、30分空いたら重要操作の前に TOTP を再入力させる。
// TOTP の確認に成功したときに発行し、proxy.ts が期限内の操作のたびに延長する。
export const MFA_COOKIE = "kaikei_mfa";
export const MFA_IDLE_MS = 30 * 60 * 1000;

// Safari は http://localhost で Secure の Cookie を受け取らない。手元で動かすときだけ外す（未設定なら付ける側に倒す）
const secure = process.env.NODE_ENV === "production" && !/^http:\/\/localhost(:|\/|$)/.test(process.env.APP_BASE_URL ?? "");

export const mfaCookieOptions = { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: MFA_IDLE_MS / 1000 } as const;

/** Supabase のログイン Cookie。ブラウザの JavaScript は Supabase を使わないので、読めないようにする */
export const authCookieOptions = { httpOnly: true, sameSite: "lax", secure, path: "/" } as const;

function sign(body: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("環境変数 SUPABASE_SECRET_KEY が設定されていません");
  const key = createHmac("sha256", secret).update("kaikei-mfa-stamp").digest();
  return createHmac("sha256", key).update(body).digest("base64url");
}

/** subject はユーザーIDとセッションID。別の人や別のログインの Cookie は使えない */
export function issueStamp(subject: string, now = Date.now()) {
  const body = `${now}.${subject}`;
  return `${body}.${sign(body)}`;
}

export function isStampFresh(value: string | undefined, subject: string, now = Date.now()) {
  if (!value) return false;
  const i = value.lastIndexOf(".");
  const body = value.slice(0, i);
  const given = Buffer.from(value.slice(i + 1));
  const expected = Buffer.from(sign(body));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  const j = body.indexOf(".");
  const age = now - Number(body.slice(0, j));
  return body.slice(j + 1) === subject && age >= 0 && age < MFA_IDLE_MS;
}

export const stampSubject = (claims: { sub?: string; session_id?: string }) => `${claims.sub}:${claims.session_id}`;
