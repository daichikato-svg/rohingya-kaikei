import "server-only";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export type Snapshot = {
  expense_type: string;
  used_on: string;
  project_name: string | null;
  content: string | null;
  requested_amount: number;
  note: string | null;
  receipts: { id: string; name: string }[];
};

/** 申請の詳細一式。見える範囲は RLS が決める */
export async function getExpenseDetail(id: string) {
  const supabase = await createClient();
  const { data: e, error } = await supabase.from("expense_requests").select("*, categories(name)").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`query failed: ${error.code}`);
  if (!e) return null;
  const [receipts, events, revisions, payments, totals] = await Promise.all([
    supabase.from("expense_receipts").select("id, original_name, mime_type, removed_at, purged_at").eq("request_id", id).order("created_at"),
    supabase.from("expense_status_events").select("*").eq("request_id", id).order("created_at", { ascending: false }),
    supabase.from("expense_request_revisions").select("revision_no, snapshot, created_at").eq("request_id", id).order("revision_no", { ascending: false }),
    supabase.rpc("expense_payment_history", { p_id: id }),
    supabase.rpc("expense_paid_totals", { p_ids: [id] }),
  ]);
  return {
    ...e,
    receipts: must(receipts),
    events: must(events),
    revisions: must(revisions).map((r) => ({ ...r, snapshot: r.snapshot as unknown as Snapshot })),
    payments: must(payments),
    paid: must(totals)[0]?.paid ?? 0,
  };
}
export type ExpenseDetail = NonNullable<Awaited<ReturnType<typeof getExpenseDetail>>>;
