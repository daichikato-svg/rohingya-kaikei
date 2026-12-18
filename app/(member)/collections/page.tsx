import type { Metadata } from "next";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateText, yenText } from "@/lib/format";
import { collectionStatus } from "@/lib/labels";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "500円徴収" };

export default async function CollectionsPage() {
  const viewer = await requireMember();
  const supabase = await createClient();
  const rows = must(
    await supabase.from("collection_members").select("id, status, collection_requests!inner(activity_date, amount_per_person, categories(name))").eq("user_id", viewer.id).is("collection_requests.deleted_at", null).order("created_at", { ascending: false }).limit(200),
  );
  const open = rows.filter((r) => r.status === "unpaid");
  const rest = rows.filter((r) => r.status !== "unpaid");
  const render = (list: typeof rows) => (
    <List>
      {list.map((r) => (
        <ListLink key={r.id} href={`/collections/${r.id}`} title={r.collection_requests.categories.name} meta={`活動日 ${dateText(r.collection_requests.activity_date)}`} aside={yenText(r.collection_requests.amount_per_person)} badge={<StatusBadge status={collectionStatus[r.status]} />} />
      ))}
    </List>
  );
  return (
    <Page title="500円徴収">
      <Card title={`未払い（${open.length}件）`}>{open.length ? render(open) : <Empty>未払いの徴収はありません</Empty>}</Card>
      {rest.length > 0 && <Card title="報告済み・確認済み">{render(rest)}</Card>}
    </Page>
  );
}
