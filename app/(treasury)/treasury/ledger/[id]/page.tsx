import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { AttachButton } from "@/components/form/attach-button";
import { TextareaField, YenField } from "@/components/form/inputs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Alert, Details } from "@/components/ui/data";
import { Muted, Page, Split } from "@/components/ui/layout";
import { NewTabLink } from "@/components/ui/new-tab-link";
import { requireTreasurer } from "@/lib/auth";
import { dateText, dateTimeText, yenText } from "@/lib/format";
import { sourceLabel } from "@/lib/labels";
import { getReversedIds, TXN_COLUMNS, txnTitle } from "@/lib/ledger";
import { isUuid } from "@/lib/paging";
import { maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { correctTransaction, reverseTransaction } from "../actions";

export const metadata: Metadata = { title: "取引の詳細" };

export default async function TransactionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTreasurer();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const t = maybe(await supabase.from("accounting_transactions").select(TXN_COLUMNS).eq("id", id).maybeSingle());
  if (!t) notFound();
  const reversed = (await getReversedIds(supabase, [id])).has(id);
  const changeable = t.source !== "reversal" && !reversed;
  const items: [string, React.ReactNode][] = [
    ["種類", `${t.direction === "income" ? "収入" : "支出"}・${sourceLabel[t.source]}`], ["金額", <strong key="a">{yenText(t.signed_amount)}</strong>], ["区分", t.categories.name],
    ["日付", dateText(t.txn_date)], ["活動日・利用日", dateText(t.activity_date)], ["備考", t.income_records?.note ?? t.manual_expenses?.note ?? "—"],
    ["登録者", t.author.full_name], ["登録日時", dateTimeText(t.created_at)],
  ];
  if (t.reason) items.push(["理由", t.reason]);
  if (t.reverses_id) items.push(["元の取引", <Link key="r" href={`/treasury/ledger/${t.reverses_id}`}>開く</Link>]);
  if (t.expense_request_id) items.push(["経費申請", <Link key="e" href={`/treasury/expenses/${t.expense_request_id}`}>開く</Link>]);
  if (t.collection_request_id) items.push(["徴収依頼", <Link key="c" href={`/treasury/collections/${t.collection_request_id}`}>開く</Link>]);
  const m = t.manual_expenses;
  return (
    <Page title={txnTitle(t)} back={{ href: "/treasury/ledger", label: "収支" }} action={reversed && <Badge>取消・訂正済み</Badge>}>
      <Split
        main={
          <>
            <Card title="取引"><Details items={items} /></Card>
            {m && (
              <Card title="領収書">
                {!m.receipt_path ? <><Muted>画像か PDF を1つ添付できます（任意）。添付した後は差し替えられません。</Muted><AttachButton kind="manual" targetId={m.id} /></>
                  : m.receipt_purged_at ? <Muted>保管期間が過ぎたため削除済みです。</Muted>
                  : m.receipt_archived_at ? <Muted>控えに保管中です（保存先から外し、バックアップにだけ残しています）。</Muted>
                  : <NewTabLink href={`/files/manual/${m.id}`}>添付した領収書を表示する</NewTabLink>}
              </Card>
            )}
          </>
        }
        side={changeable ? (
          <>
            <Card title="金額を訂正する">
              <Muted>元の取引を打ち消し、正しい金額の取引を元の日付（{dateText(t.txn_date)}）で追加します。</Muted>
              <ActionForm action={correctTransaction} hidden={{ id }} submitLabel="訂正する" confirm={{ title: "この取引を訂正しますか？", description: "元の月の報告の数字も変わります。訂正の履歴は残ります。" }}>
                <YenField name="amount" label="正しい金額" required hint={`今の金額 ${yenText(t.amount)}`} />
                <TextareaField name="reason" label="理由" required maxLength={500} />
              </ActionForm>
            </Card>
            <Card title="取り消す">
              <Muted>
                日付や区分を間違えたときは、取り消してから登録し直します。
                {t.collection_request_id && "徴収の取引を取り消すと、その会員は未払いに戻ります（理由は会員に表示されます）。"}
                {t.expense_request_id && "振込の取引を取り消すと、その申請は振込待ちに戻ります（理由は申請者に表示されます）。"}
              </Muted>
              <ActionForm action={reverseTransaction} hidden={{ id }} variant="destructive" submitLabel="取り消す" confirm={{ title: "この取引を取り消しますか？", description: "同じ金額を打ち消す取引を追加します。元の月の報告の数字も変わります。", label: "取引を取り消す" }}>
                <TextareaField name="reason" label="理由" required maxLength={500} />
              </ActionForm>
            </Card>
          </>
        ) : <Alert>{reversed ? "この取引はすでに取消・訂正されています。" : "取消の取引は変更できません。"}</Alert>}
      />
    </Page>
  );
}
