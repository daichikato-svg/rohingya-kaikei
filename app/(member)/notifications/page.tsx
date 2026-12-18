import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { markAllRead } from "./actions";

export const metadata: Metadata = { title: "通知" };

export default async function NotificationsPage() {
  await requireMember();
  const supabase = await createClient();
  const rows = must(await supabase.from("notifications").select("id, title, body, link, read_at, created_at").order("created_at", { ascending: false }).limit(100));
  const unread = rows.some((r) => !r.read_at);
  return (
    <Page title="通知" action={unread && <ActionForm inline size="sm" variant="outline" action={markAllRead} submitLabel="すべて既読にする" />}>
      <Card>
        {rows.length ? (
          <List>
            {/* 開いたときに既読にする処理なので、先読みした結果を使い回させない */}
            {rows.map((n) => (
              <ListLink key={n.id} href={`/notifications/${n.id}`} prefetch={false} unread={!n.read_at} title={n.title} meta={<>{n.body}<br />{dateTimeText(n.created_at)}{!n.read_at && "・未読"}</>} />
            ))}
          </List>
        ) : (
          <Empty>通知はまだありません</Empty>
        )}
      </Card>
    </Page>
  );
}
