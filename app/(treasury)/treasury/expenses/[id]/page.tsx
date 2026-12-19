import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BankCard } from "@/components/bank/bank-card";
import { ExpenseAmounts, ExpenseHistory, ExpenseInfo, ExpensePayments, ExpenseReceipts } from "@/components/expense/expense-detail";
import { ActionForm } from "@/components/form/action-form";
import { DateField, TextareaField, YenField } from "@/components/form/inputs";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import { Muted, Page, Row, Split } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { getExpenseDetail } from "@/lib/expenses";
import { todayJst, yenText } from "@/lib/format";
import { expenseStatus } from "@/lib/labels";
import { isUuid } from "@/lib/paging";
import { getSettings, maybe, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { approveExpense, changeApprovedAmount, deleteExpense, recordPayment, returnExpense, reviewExpense } from "../actions";

export const metadata: Metadata = { title: "経費申請の詳細" };

export default async function TreasuryExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireTreasurer();
  const { id } = await params;
  const e = isUuid(id) ? await getExpenseDetail(id) : null;
  if (!e || !e.submitted_at) notFound();
  const supabase = await createClient();
  const [people, bankResult, settings] = await Promise.all([
    supabase.from("profiles").select("id, full_name").in("id", [...new Set([e.applicant_id, ...e.events.map((v) => v.actor_id)])]),
    supabase.from("bank_accounts").select("account_last4").eq("user_id", e.applicant_id).maybeSingle(),
    getSettings(),
  ]);
  // 読み込みに失敗したときに「口座未登録」と表示しないよう、失敗は例外にする
  const bank = maybe(bankResult);
  const names = new Map(must(people).map((p) => [p.id, p.full_name]));
  const name = names.get(e.applicant_id) ?? "不明";
  const open = e.status === "submitted" || e.status === "reviewing";
  const decided = e.status === "approved" || e.status === "paid";
  // 承認したが、まだ振り込んでいない（振込額が0円の）申請は、差し戻しと削除（取消）ができる
  const cancellable = e.status === "approved" && e.paid === 0;
  const deletable = open || e.status === "returned" || e.status === "withdrawn" || cancellable;
  const isSelf = e.applicant_id === viewer.id;
  const remaining = (e.approved_amount ?? 0) - e.paid;
  const hidden = { id };
  const bankCard = <BankCard key="bank" userId={e.applicant_id} last4={bank?.account_last4 ?? null} />;

  return (
    <Page
      title={`${name}さんの経費申請`}
      back={{ href: "/treasury/expenses", label: "経費申請" }}
      action={<Row><StatusBadge status={expenseStatus[e.status]} />{e.is_self_approved && <Badge tone="info">自己承認</Badge>}</Row>}
    >
      <Split
        main={
          <>
            <ExpenseAmounts e={e} />
            <ExpenseInfo e={e} applicant={name} />
            <ExpenseReceipts e={e} />
            <ExpensePayments e={e} />
            <ExpenseHistory e={e} names={names} />
          </>
        }
        side={
          <>
            {(open || decided) && bankCard}
            {open && (
              <Card title="承認する">
                {e.status === "submitted" && <ActionForm inline size="sm" variant="secondary" action={reviewExpense} hidden={hidden} submitLabel="確認中にする" />}
                {isSelf && (settings.allow_self_approval
                  ? <Alert tone="warning">自分の申請です。承認すると「自己承認」と記録し、ほかの会計担当者に通知します。</Alert>
                  : <Alert tone="warning">自分の申請は承認できない設定です。</Alert>)}
                <ActionForm
                  action={approveExpense}
                  hidden={{ ...hidden, revision: String(e.revisions[0]?.revision_no ?? 0) }}
                  submitLabel="承認する"
                  disabled={!bank || (isSelf && !settings.allow_self_approval)}
                  confirm={{ title: "この申請を承認しますか？", description: "承認しても支出にはなりません。振り込んだ後に、振込を記録してください。" }}
                >
                  <YenField name="amount" label="承認額" required defaultValue={e.requested_amount ?? ""} />
                  <TextareaField name="reason" label="減額の理由" maxLength={500} hint="申請額より少なくするときは必須です。申請者にも表示されます。" />
                </ActionForm>
              </Card>
            )}
            {(open || cancellable) && (
              <Card title="差し戻す">
                {cancellable && <Muted>承認を取り消して、申請者に修正してもらいます。</Muted>}
                <ActionForm action={returnExpense} hidden={hidden} variant="outline" submitLabel="差し戻す" confirm={{ title: "この申請を差し戻しますか？", description: cancellable ? "承認を取り消し、申請者に理由を通知します。" : "申請者に理由を通知します。" }}>
                  <TextareaField name="reason" label="差し戻しの理由" required maxLength={500} />
                </ActionForm>
              </Card>
            )}
            {e.status === "approved" && (
              <Card title="振込を記録する">
                <Muted>実際に振り込んだ日と金額を記録します。複数回に分けられます。</Muted>
                {/* key は表示するたびに新しくなる。同じ画面からの再送信では二重に記録されない */}
                <ActionForm key={`${e.paid}-${remaining}`} action={recordPayment} hidden={{ ...hidden, key: randomUUID() }} submitLabel="振込を記録する" confirm={{ title: "振込を記録しますか？", description: "記録すると会計台帳に支出として計上されます。" }}>
                  <DateField name="paidOn" label="振込日" required defaultValue={todayJst()} max={todayJst()} />
                  <YenField name="amount" label="振込額" required defaultValue={remaining} hint={`残り ${yenText(remaining)}`} />
                </ActionForm>
              </Card>
            )}
            {decided && (
              <Card title="承認額を変更する">
                <ActionForm action={changeApprovedAmount} hidden={hidden} variant="outline" submitLabel="変更する" resetOnSuccess confirm={{ title: "承認額を変更しますか？", description: "変更前後の金額と理由が履歴に残ります。" }}>
                  <YenField name="amount" label="新しい承認額" required hint={`今の承認額 ${yenText(e.approved_amount)}・申請額 ${yenText(e.requested_amount)}まで`} />
                  <TextareaField name="reason" label="理由" required maxLength={500} />
                </ActionForm>
                <Muted>振込の入力を間違えたときは、「収支」の台帳で取消・訂正してください。</Muted>
              </Card>
            )}
            {deletable && (
              <Card title={cancellable ? "承認を取り消して削除する" : "申請を削除する"}>
                {cancellable && <Muted>誤って承認した申請や、二重の申請に使います。振込を記録した申請は、先に「収支」の台帳で振込を取り消してください。</Muted>}
                <ActionForm action={deleteExpense} hidden={hidden} variant="destructive" submitLabel="削除する" confirm={{ title: "この申請を削除しますか？", description: cancellable ? "承認を取り消し、申請者の画面からも見えなくなります。申請者には理由を通知します。削除した記録は操作履歴に残ります。" : "申請者の画面からも見えなくなります。削除した記録は操作履歴に残ります。" }}>
                  <TextareaField name="reason" label="削除の理由" required maxLength={500} />
                </ActionForm>
              </Card>
            )}
          </>
        }
      />
    </Page>
  );
}
