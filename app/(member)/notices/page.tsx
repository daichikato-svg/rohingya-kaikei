import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Pager } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { PAGE_SIZE, pageRange, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "お知らせ" };

export default async function NoticesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireMember();
  const page = parsePage((await searchParams).page);
  const supabase = await createClient();
  const rows = must(await supabase.from("notices").select("id, title, importance, author_name, created_at").order("created_at", { ascending: false }).order("id").range(...pageRange(page)));
  return (
    <Page title="お知らせ">
      <Card>
        {rows.length ? (
          <List>
            {rows.slice(0, PAGE_SIZE).map((n) => (
              <ListLink key={n.id} href={`/notices/${n.id}`} title={n.title} meta={`${dateTimeText(n.created_at)}・${n.author_name}`} badge={n.importance === "important" && <Badge tone="danger">重要</Badge>} />
            ))}
          </List>
        ) : (
          <Empty>お知らせはまだありません</Empty>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} href={(p) => `/notices?page=${p}`} />
    </Page>
  );
}
