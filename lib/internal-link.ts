/**
 * サイト内のリンクだけを移動先として受け付ける。外部のサイトに移動させないため。
 * URL の解析はタブや改行を取り除くので（"/\t/example.com" は "//example.com" になる）、
 * 文字列の形だけでなく、解析した結果が同じサイトかも確かめる
 */
export function internalLink(link: unknown, base: string): URL | null {
  if (typeof link !== "string" || !link.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(link)) return null;
  try {
    const url = new URL(link, base);
    return url.origin === new URL(base).origin ? url : null;
  } catch {
    return null;
  }
}
