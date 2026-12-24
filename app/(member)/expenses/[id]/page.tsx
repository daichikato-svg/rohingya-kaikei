import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExpenseAmounts, ExpenseHistory, ExpenseInfo, ExpensePayments, ExpenseReceipts } from "@/components/expense/expense-detail";
import { ActionForm } from "@/components/form/action-form";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import { Page, Row } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { getExpenseDetail } from "@/lib/expenses";
import { expenseStatus } from "@/lib/labels";
import { isUuid } from "@/lib/paging";
import { withdrawExpense } from "../actions";

export const metadata: Metadata = { title: "申請の詳細" };

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireMember();
  const { id } = await params;
  const e = isUuid(id) ? await getExpenseDetail(id) : null;
  if (!e || e.applicant_id !== viewer.id) notFound();
  const editable = e.status === "draft" || e.status === "submitted" || e.status === "returned";
  const reason = e.status === "returned" ? e.events.find((v) => v.to_status === "returned")?.reason : null;
  return (
    <Page title="申請の詳細" back={{ href: "/expenses", label: "経費申請" }} action={<StatusBadge status={expenseStatus[e.status]} />} narrow>
      {reason && <Alert tone="danger" title="差し戻しの理由">{reason}</Alert>}
      <ExpenseAmounts e={e} />
      {editable && (
        <Row>
          <Button asChild><Link href={`/expenses/${id}/edit`}>{e.status === "draft" ? "続きを入力する" : e.status === "returned" ? "修正して再提出する" : "内容を修正する"}</Link></Button>
          <ActionForm inline variant="outline" action={withdrawExpense} hidden={{ id }} submitLabel="取り下げる" confirm={{ title: "この申請を取り下げますか？", description: "取り下げた申請は元に戻せません。必要なら新しく申請してください。" }} />
        </Row>
      )}
      <ExpenseInfo e={e} />
      <ExpenseReceipts e={e} />
      <ExpensePayments e={e} />
      <ExpenseHistory e={e} />
    </Page>
  );
}
