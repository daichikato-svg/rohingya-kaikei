import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Pager } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { PAGE_SIZE, pageRange, parsePage } from "@/lib/paging";
import { getUnreadCount, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { markAllRead } from "./actions";

export const metadata: Metadata = { title: "通知" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireMember();
  const page = parsePage((await searchParams).page);
  const supabase = await createClient();
  const [result, unread] = await Promise.all([
    supabase.from("notifications").select("id, title, body, link, read_at, created_at").order("created_at", { ascending: false }).order("id").range(...pageRange(page)),
    // 「すべて既読にする」は、このページに見えていない未読も既読にするので、件数は全体で数える
    getUnreadCount(),
  ]);
  const rows = must(result);
  return (
    <Page title="通知" action={unread > 0 && <ActionForm inline size="sm" variant="outline" action={markAllRead} submitLabel="すべて既読にする" />}>
      <Card>
        {rows.length ? (
          <List>
            {/* 開いたときに既読にする処理なので、先読みした結果を使い回させない */}
            {rows.slice(0, PAGE_SIZE).map((n) => (
              <ListLink key={n.id} href={`/notifications/${n.id}`} prefetch={false} unread={!n.read_at} title={n.title} meta={<>{n.body}<br />{dateTimeText(n.created_at)}{!n.read_at && "・未読"}</>} />
            ))}
          </List>
        ) : (
          <Empty>通知はまだありません</Empty>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} href={(p) => `/notifications?page=${p}`} />
    </Page>
  );
}
