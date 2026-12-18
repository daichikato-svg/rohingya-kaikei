/** 認証コードを入れたあとに戻る会計管理画面のパス。それ以外（外部サイトなど）は受け付けない */
export const TREASURY_PATH_HEADER = "x-kaikei-path";

export function treasuryReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  // クエリは、フォームが空白に使う + も受け付ける。: や / は受け付けない（別のサイトの URL を渡せないように）
  if (!/^\/treasury(?:\/[A-Za-z0-9_-]+)*\/?(?:\?[A-Za-z0-9_=&%.+-]*)?$/.test(value)) return null;
  return value;
}
