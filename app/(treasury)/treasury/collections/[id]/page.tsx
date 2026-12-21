import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { TextareaField } from "@/components/form/inputs";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, Details, Stat } from "@/components/ui/data";
import { Grid, Muted, Page, Row } from "@/components/ui/layout";
import { NewTabLink } from "@/components/ui/new-tab-link";
import { requireTreasurer } from "@/lib/auth";
import { dateText, yenText } from "@/lib/format";
import { collectionStatus, methodLabel } from "@/lib/labels";
import { isUuid } from "@/lib/paging";
import { maybe, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { confirmPayment, deleteCollection, returnPayment } from "../actions";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "徴収依頼の詳細" };
const order = { reported: 0, unpaid: 1, confirmed: 2 };

export default async function TreasuryCollectionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTreasurer();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const [request, members, stats] = await Promise.all([
    supabase.from("collection_requests").select("*, categories(name)").eq("id", id).is("deleted_at", null).maybeSingle(),
    supabase.from("collection_members").select("*, member:profiles!collection_members_user_id_fkey(full_name, status)").eq("collection_request_id", id),
    // 集計は DB 関数の結果から、この依頼の1行だけを受け取る
    supabase.rpc("collection_stats").eq("id", id).maybeSingle(),
  ]);
  const c = maybe(request);
  const stat = maybe(stats);
  if (!c || !stat) notFound();
  const rows = must(members).sort((a, b) => order[a.status] - order[b.status] || a.member.full_name.localeCompare(b.member.full_name, "ja"));
  const locked = stat.confirmed_count > 0;
  return (
    <Page
      title={c.categories.name}
      back={{ href: "/treasury/collections", label: "500円徴収" }}
      action={!locked && (
        <Row>
          <Button asChild variant="outline" size="sm"><Link href={`/treasury/collections/${id}/edit`}>編集</Link></Button>
          <ActionForm inline size="sm" variant="destructive" action={deleteCollection} hidden={{ id }} submitLabel="削除" confirm={{ title: "この徴収依頼を削除しますか？", description: "対象の会員の画面からも消えます。", label: "削除する" }} />
        </Row>
      )}
    >
      {locked && <Alert>入金確認済みの会員がいるため、編集と削除はできません。誤りは「収支」の台帳で取消・訂正してください。</Alert>}
      <Grid cols={4}>
        <Stat label="徴収予定総額" value={yenText(stat.planned_total)} />
        <Stat label="入金確認済み総額" value={yenText(stat.confirmed_total)} />
        <Stat label="未払い" value={`${stat.unpaid_count}人`} />
        <Stat label="報告済み / 確認済み" value={`${stat.reported_count}人 / ${stat.confirmed_count}人`} />
      </Grid>
      <Card title="依頼の内容">
        <Details items={[["活動日", dateText(c.activity_date)], ["1人あたり", yenText(c.amount_per_person)], ["送金先", c.remit_to], ["備考", c.note || "—"]]} />
      </Card>
      <Card title="会員ごとの入金状況">
        <ul className={styles.members}>
          {rows.map((m) => (
            <li key={m.id} className={styles.member}>
              <div className={styles.summary}>
                <div>
                  <p className={styles.name}>{m.member.full_name}{m.member.status !== "active" && <small>（利用停止・退会）</small>}</p>
                  {m.status !== "unpaid" && m.reported_paid_on && (
                    <p className={styles.meta}>
                      {dateText(m.reported_paid_on)}・{m.payment_method && methodLabel[m.payment_method]}
                      {m.report_attachment_path && !m.attachment_purged_at && <>・{m.attachment_archived_at ? "画像（控えに保管中）" : <NewTabLink href={`/files/proof/${m.id}`}>画像</NewTabLink>}</>}
                    </p>
                  )}
                  {m.status !== "unpaid" && m.report_note && <p className={styles.meta}>メモ：{m.report_note}</p>}
                  {m.status === "unpaid" && m.returned_reason && <p className={styles.meta}>戻した理由：{m.returned_reason}</p>}
                </div>
                <StatusBadge status={collectionStatus[m.status]} />
              </div>
              {m.status !== "confirmed" && (
                <div className={styles.actions}>
                  <ActionForm inline size="sm" variant={m.status === "reported" ? "primary" : "outline"} action={confirmPayment} hidden={{ id: m.id }} submitLabel="入金を確認した" confirm={{ title: `${m.member.full_name}さんの入金を確認しましたか？`, description: `${yenText(c.amount_per_person)}を今日の日付で収入として台帳に記録します。`, label: "記録する" }} />
                  {m.status === "reported" && (
                    <details className={styles.return}>
                      <summary>未払いに戻す</summary>
                      <ActionForm action={returnPayment} hidden={{ id: m.id }} variant="outline" submitLabel="未払いに戻す" confirm={{ title: `${m.member.full_name}さんを未払いに戻しますか？`, description: "入力した理由が会員に表示され、会員はもう一度送金を報告できるようになります。", label: "戻す" }}>
                        <TextareaField name="reason" label="理由" required maxLength={500} hint="会員に表示されます。" />
                      </ActionForm>
                    </details>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <Muted>送金報告がない会員も、入金を確認できていれば確認済みにできます。</Muted>
      </Card>
    </Page>
  );
}
