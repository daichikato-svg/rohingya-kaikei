/**
 * DB の読み込み結果からエラーを取り出す。読み込みの失敗を「0件」「見つからない」と取り違えないように、エラーは必ず例外にする。
 * Supabase のクライアント（通常・管理用）に依存しないので、どちらの結果にも使える。メッセージにはコードだけを入れる
 */
type Failure = { code?: string } | null;

const fail = (error: { code?: string }) => new Error(`query failed: ${error.code}`);

/** 一覧・1行（single）・DB 関数の結果 */
export function must<T>(result: { data: T; error: Failure }): NonNullable<T> {
  if (result.error) throw fail(result.error);
  return result.data as NonNullable<T>;
}

/**
 * 1行だけ読む（maybeSingle の結果）。行がないときは null を返し、読み込みの失敗は例外にする。
 * 失敗を「見つからない」「未登録」と取り違えて表示しないため
 */
export function maybe<R extends { data: unknown; error: Failure }>(result: R): R["data"] | null {
  if (result.error) throw fail(result.error);
  return result.data;
}

/** 件数だけ読む（select の head: true, count: "exact" の結果）。失敗を「0件」と取り違えないため */
export function mustCount(result: { count: number | null; error: Failure }): number {
  if (result.error) throw fail(result.error);
  return result.count ?? 0;
}
