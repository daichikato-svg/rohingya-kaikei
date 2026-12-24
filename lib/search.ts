export type Search = Promise<Record<string, string | string[] | undefined>>;
/** 検索条件を文字列だけにそろえる（同じ名前が複数あれば最初の値） */
export async function readSearch(search: Search): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(await search)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value) out[k] = value;
  }
  return out;
}
export const toQuery = (params: Record<string, string | undefined>) =>
  "?" + new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
/** 部分一致の検索（ilike）に使う形。入力の % _ \ は文字そのものとして探す */
export const likeText = (v: string) => `%${v.replace(/[\\%_]/g, "\\$&")}%`;
