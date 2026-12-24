import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { isUuid } from "@/lib/paging";
import { maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { deleteNotice } from "../actions";
import { NoticeForm } from "../notice-form";

export const metadata: Metadata = { title: "お知らせを編集する" };

export default async function EditNoticePage({ params }: { params: Promise<{ id: string }> }) {
  await requireTreasurer();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = maybe(await (await createClient()).from("notices").select("id, title, body, importance").eq("id", id).maybeSingle());
  if (!data) notFound();
  return (
    <Page title="お知らせを編集する" back={{ href: "/treasury/notices", label: "お知らせ" }} narrow action={<ActionForm inline variant="destructive" size="sm" action={deleteNotice} hidden={{ id }} submitLabel="削除" confirm={{ title: "このお知らせを削除しますか？", description: "会員の画面から見えなくなります。", label: "削除する" }} />}>
      <NoticeForm notice={data} />
    </Page>
  );
}
