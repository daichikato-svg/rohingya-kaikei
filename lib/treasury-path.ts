/**
 * 開いている画面のパスとクエリ。proxy.ts がすべてのリクエストに入れる（ブラウザから送られた同名のヘッダーは上書きする）。
 * 認証コードを入れたあとや、ログインし直したあとに元の画面へ戻すために使う
 */
export const PAGE_PATH_HEADER = "x-kaikei-path";

/** 認証コードを入れたあとに戻る会計管理画面のパス。それ以外（外部サイトなど）は受け付けない */

export function treasuryReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  // クエリは、フォームが空白に使う + も受け付ける。: や / は受け付けない（別のサイトの URL を渡せないように）
  if (!/^\/treasury(?:\/[A-Za-z0-9_-]+)*\/?(?:\?[A-Za-z0-9_=&%.+-]*)?$/.test(value)) return null;
  return value;
}
