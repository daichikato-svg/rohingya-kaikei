import "server-only";
import { describeError, scheduleAppError } from "@/lib/error-log";

/**
 * 想定外のエラーを、処理名とエラーの種類・コードだけサーバーの記録に残す。
 * メッセージ本文には口座番号・トークン・メールアドレスが入ることがあるので残さない。
 * Vercel のログは1時間で消えるので、同じ内容を DB（app_errors）にも残し、管理者が設定 →「エラーの記録」で見る
 */
export function logUnexpected(where: string, e: unknown) {
  const { name, code } = describeError(e);
  console.error(`${where} failed: ${name}${code ? ` ${code}` : ""}`);
  scheduleAppError({ source: where, name, code });
}

/**
 * DB 関数の失敗を、関数名とエラーコードだけサーバーの記録に残す（toUserError と同じ形）。
 * 引数やメッセージには個人情報が含まれることがあるので残さない。
 * 権限がない（42501）のは、ログインが切れたときなどにも起きるので DB には残さない
 */
export function logRpcFailure(name: string, error: { code?: string }) {
  console.error(`rpc ${name} failed: ${error.code}`);
  if (error.code !== "42501") scheduleAppError({ source: `rpc.${name}`, name: "PostgrestError", code: error.code });
}
