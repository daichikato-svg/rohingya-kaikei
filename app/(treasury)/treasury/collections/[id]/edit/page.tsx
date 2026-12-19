import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { isUuid } from "@/lib/paging";
import { maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { CollectionForm } from "../../collection-form";

export const metadata: Metadata = { title: "徴収依頼を編集する" };

export default async function EditCollectionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTreasurer();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const c = maybe(await (await createClient()).from("collection_requests").select("*, collection_members(user_id, status)").eq("id", id).is("deleted_at", null).maybeSingle());
  if (!c || c.collection_members.some((m) => m.status === "confirmed")) notFound();
  return (
    <Page title="徴収依頼を編集する" back={{ href: `/treasury/collections/${id}`, label: "徴収依頼の詳細" }} narrow>
      <CollectionForm initial={{ id, purposeId: c.purpose_id, activityDate: c.activity_date, amount: c.amount_per_person, remitTo: c.remit_to, note: c.note, users: c.collection_members.map((m) => m.user_id) }} />
    </Page>
  );
}
