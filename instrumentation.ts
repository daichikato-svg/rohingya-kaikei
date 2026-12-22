import type { Instrumentation } from "next";

/**
 * 画面の表示（Server Component）・Route Handler・Server Action・proxy で捕まえられなかったエラーを DB に残す。
 * error.tsx に出すエラー番号（digest）も残し、問い合わせのときに突き合わせられるようにする。
 * メッセージ本文・リクエストのヘッダー・クエリは残さない（lib/error-log.ts）
 */
export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  // DB への記録は Node.js のサーバーでだけ行う
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { recordRequestError } = await import("./lib/error-log");
    await recordRequestError(err, context);
  } catch {
    // 記録できなくても、Next.js のエラーの扱い（error.tsx の表示）は変えない
  }
};
