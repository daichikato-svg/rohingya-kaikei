import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Pager } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { PAGE_SIZE, pageRange, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { readSearch, type Search } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "お知らせの管理" };

export default async function TreasuryNoticesPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const page = parsePage((await readSearch(searchParams)).page);
  const supabase = await createClient();
  const rows = must(await supabase.from("notices").select("id, title, importance, author_name, created_at").order("created_at", { ascending: false }).order("id").range(...pageRange(page)));
  return (
    <Page title="お知らせ" action={<Button asChild><Link href="/treasury/notices/new">投稿する</Link></Button>}>
      <Card>
        {rows.length ? (
          <List>
            {rows.slice(0, PAGE_SIZE).map((n) => <ListLink key={n.id} href={`/treasury/notices/${n.id}`} title={n.title} meta={`${dateTimeText(n.created_at)}・${n.author_name}`} badge={n.importance === "important" && <Badge tone="danger">重要</Badge>} />)}
          </List>
        ) : <Empty>お知らせはまだありません</Empty>}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} href={(p) => `/treasury/notices?page=${p}`} />
    </Page>
  );
}
