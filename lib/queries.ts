import "server-only";
import { must, mustCount } from "@/lib/query-result";
import { createClient } from "@/lib/supabase/server";
import type { Enums } from "@/lib/supabase/database.types";

// 読み込み結果のエラー処理は lib/query-result.ts（Supabase のクライアントに依存しない）。画面からはここ経由でも使える
export { must, maybe, mustCount } from "@/lib/query-result";

export async function getUnreadCount() {
  const supabase = await createClient();
  return mustCount(await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null));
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
