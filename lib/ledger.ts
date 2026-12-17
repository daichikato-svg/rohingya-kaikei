import "server-only";
import type { createClient } from "@/lib/supabase/server";

export const TXN_COLUMNS =
  "id, direction, amount, signed_amount, txn_date, activity_date, source, reason, reverses_id, created_at, expense_request_id, collection_request_id, categories(name), author:profiles!accounting_transactions_created_by_fkey(full_name), income_records(title, note), manual_expenses(id, title, note, receipt_path, receipt_purged_at), expense_requests(applicant:profiles!expense_requests_applicant_id_fkey(full_name)), collection_members(member:profiles!collection_members_user_id_fkey(full_name))" as const;

type Named = {
  categories: { name: string };
  income_records: { title: string } | null;
  manual_expenses: { title: string } | null;
  expense_requests: { applicant: { full_name: string } } | null;
  collection_members: { member: { full_name: string } } | null;
};
export function txnTitle(t: Named) {
  if (t.income_records) return t.income_records.title;
  if (t.manual_expenses) return t.manual_expenses.title;
  if (t.expense_requests) return `経費：${t.expense_requests.applicant.full_name}`;
  if (t.collection_members) return `徴収：${t.collection_members.member.full_name}`;
  return t.categories.name;
}

/** 取消・訂正で打ち消された取引のID */
export async function getReversedIds(supabase: Awaited<ReturnType<typeof createClient>>, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const { data, error } = await supabase.from("accounting_transactions").select("reverses_id").in("reverses_id", ids);
  if (error) throw new Error(`query failed: ${error.code}`);
  return new Set(data.map((r) => r.reverses_id));
}
