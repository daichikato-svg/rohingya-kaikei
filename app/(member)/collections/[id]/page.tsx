import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { AttachButton } from "@/components/form/attach-button";
import { DateField, SelectField, TextareaField } from "@/components/form/inputs";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Alert, Details } from "@/components/ui/data";
import { Muted, Page, UserText } from "@/components/ui/layout";
import { NewTabLink } from "@/components/ui/new-tab-link";
import { requireMember } from "@/lib/auth";
import { dateText, dateTimeText, todayJst, yenText } from "@/lib/format";
import { collectionStatus, methodLabel } from "@/lib/labels";
import { isUuid } from "@/lib/paging";
import { maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { reportPayment } from "../actions";

export const metadata: Metadata = { title: "徴収の詳細" };

export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const m = maybe(await supabase.from("collection_members").select("*, collection_requests!inner(activity_date, amount_per_person, remit_to, note, categories(name))").eq("id", id).eq("user_id", viewer.id).is("collection_requests.deleted_at", null).maybeSingle());
  if (!m) notFound();
  const c = m.collection_requests;
  const proof = m.report_attachment_path && !m.attachment_purged_at;
  // 保存先から外した画像（#100）は、開かずに「控えに保管中」と出す
  const proofLink = (label: string) => (m.attachment_archived_at ? "控えに保管中" : <NewTabLink key="p" href={`/files/proof/${id}`}>{label}</NewTabLink>);
  return (
    <Page title={c.categories.name} back={{ href: "/collections", label: "500円徴収" }} action={<StatusBadge status={collectionStatus[m.status]} />} narrow>
      {m.status === "unpaid" && m.returned_reason && <Alert tone="danger" title="未払いに戻された理由">{m.returned_reason}</Alert>}
      <Card title="徴収の内容">
        <Details items={[["金額", yenText(c.amount_per_person)], ["活動日", dateText(c.activity_date)], ["備考", c.note || "—"]]} />
      </Card>
      <Card title="送金先"><UserText>{c.remit_to}</UserText></Card>
      {m.status === "unpaid" ? (
        <Card title="送金を報告する">
          <Muted>送金した後に報告してください。会計担当者が入金を確認すると完了です。</Muted>
          <Muted>送金画面のスクリーンショット（任意）{proof && <>：{proofLink("添付済みの画像を見る")}</>}</Muted>
          <AttachButton kind="proof" targetId={id} />
          <ActionForm action={reportPayment} hidden={{ id }} submitLabel="送金を報告する" confirm={{ title: "送金を報告しますか？", description: `${yenText(c.amount_per_person)}を送金済みであることを確認してください。`, label: "報告する" }}>
            <DateField name="paidOn" label="送金日" required defaultValue={todayJst()} max={todayJst()} />
            <SelectField name="method" label="支払い方法" required placeholder="選んでください" options={Object.entries(methodLabel).map(([value, label]) => ({ value, label }))} />
            <TextareaField name="note" label="メモ" maxLength={500} />
          </ActionForm>
        </Card>
      ) : (
        <Card title="送金報告">
          <Details
            items={[
              ["送金日", dateText(m.reported_paid_on)], ["支払い方法", m.payment_method ? methodLabel[m.payment_method] : "—"], ["メモ", m.report_note || "—"],
              ["画像", proof ? proofLink("表示する") : "—"], ["報告日時", dateTimeText(m.reported_at)], ["確認日時", dateTimeText(m.confirmed_at)],
            ]}
          />
        </Card>
      )}
    </Page>
  );
}
