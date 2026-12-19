import "server-only";

/**
 * 想定外のエラーを、処理名とエラーの種類・コードだけサーバーの記録に残す。
 * メッセージ本文には口座番号・トークン・メールアドレスが入ることがあるので残さない
 */
export function logUnexpected(where: string, e: unknown) {
  const name = e instanceof Error ? e.name : "unknown";
  const raw = typeof e === "object" && e !== null ? ((e as { code?: unknown }).code ?? (e as { status?: unknown }).status) : undefined;
  const code = (typeof raw === "string" || typeof raw === "number") && /^[\w.-]{1,40}$/.test(String(raw)) ? ` ${raw}` : "";
  console.error(`${where} failed: ${name}${code}`);
}
