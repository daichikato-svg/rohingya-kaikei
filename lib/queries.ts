import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Enums } from "@/lib/supabase/database.types";

/** 読み込みの失敗を「0件」と取り違えないように、エラーは必ず例外にする */
export function must<T>(result: { data: T; error: { code?: string } | null }): NonNullable<T> {
  if (result.error) throw new Error(`query failed: ${result.error.code}`);
  return result.data as NonNullable<T>;
}

/**
 * 1行だけ読む（maybeSingle の結果）。行がないときは null を返し、読み込みの失敗は例外にする。
 * 失敗を「見つからない」「未登録」と取り違えて表示しないため
 */
export function maybe<R extends { data: unknown; error: { code?: string } | null }>(result: R): R["data"] | null {
  if (result.error) throw new Error(`query failed: ${result.error.code}`);
  return result.data;
}

export async function getUnreadCount() {
  const supabase = await createClient();
  const { count, error } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  if (error) throw new Error("query failed");
  return count ?? 0;
}

/** 選択肢に使う区分。current は、無効になった後も編集画面で選べるようにする */
export async function getCategories(kind: Enums<"category_kind">, current?: string) {
  const supabase = await createClient();
  const rows = must(await supabase.from("categories").select("id, name, requires_project, is_active").eq("kind", kind).order("sort_order"));
  return rows.filter((c) => c.is_active || c.id === current);
}
export const toOptions = (rows: { id: string; name: string }[]) => rows.map((c) => ({ value: c.id, label: c.name }));

export async function getPaidTotals(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const supabase = await createClient();
  const rows = must(await supabase.rpc("expense_paid_totals", { p_ids: ids }));
  return new Map(rows.map((r) => [r.request_id, r.paid]));
}

export async function getSettings() {
  const supabase = await createClient();
  return must(await supabase.from("app_settings").select("allow_self_approval, expense_deadline_months, receipt_retention_years").single());
}
