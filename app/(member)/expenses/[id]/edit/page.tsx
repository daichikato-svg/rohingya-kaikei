import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { todayJst } from "@/lib/format";
import { isUuid } from "@/lib/paging";
import { getCategories, getSettings, maybe, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { ExpenseForm } from "../../expense-form";

export const metadata: Metadata = { title: "申請を修正する" };

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const e = maybe(await supabase.from("expense_requests").select("*").eq("id", id).eq("applicant_id", viewer.id).is("deleted_at", null).maybeSingle());
  if (!e || (e.status !== "draft" && e.status !== "submitted" && e.status !== "returned")) notFound();
  const [types, settings, bankResult, receipts, reasonResult] = await Promise.all([
    // 無効にされた区分の申請でも、今の区分を選択肢に残す（ないと別の区分に変わってしまうため）
    getCategories("expense_type", e.expense_type_id),
    getSettings(),
    supabase.from("bank_accounts").select("user_id").eq("user_id", viewer.id).maybeSingle(),
    supabase.from("expense_receipts").select("id, original_name").eq("request_id", id).is("removed_at", null).order("created_at"),
    supabase.from("expense_status_events").select("reason").eq("request_id", id).eq("to_status", "returned").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const bank = maybe(bankResult);
  const reason = maybe(reasonResult);
  return (
    <Page title="申請を修正する" back={{ href: `/expenses/${id}`, label: "申請の詳細" }} narrow>
      {e.status === "returned" && reason && <Alert tone="danger" title="差し戻しの理由">{reason.reason}</Alert>}
      <ExpenseForm
        types={types}
        today={todayJst()}
        deadlineMonths={settings.expense_deadline_months}
        hasBank={!!bank}
        initial={{
          id, status: e.status, typeId: e.expense_type_id, usedOn: e.used_on, project: e.project_name, content: e.content, amount: e.requested_amount, note: e.note,
          receipts: must(receipts).map((r) => ({ id: r.id, name: r.original_name })),
        }}
      />
    </Page>
  );
}
