import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, Pager } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { dateText, yenText } from "@/lib/format";
import { PAGE_SIZE, pageRange, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { readSearch, type Search } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "500円徴収の管理" };

export default async function TreasuryCollectionsPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const page = parsePage((await readSearch(searchParams)).page);
  // 活動のたびに作るので年々増える。新しい順に1ページずつ読む（同じ日付でもページをまたいで重複しないよう id でも並べる）
  const all = must(
    await (await createClient())
      .rpc("collection_stats")
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(...pageRange(page)),
  );
  const rows = all.slice(0, PAGE_SIZE);
  return (
    <Page title="500円徴収" action={<Button asChild><Link href="/treasury/collections/new">徴収依頼を作成する</Link></Button>}>
      <Card>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          empty="徴収依頼はまだありません"
          columns={[
            { label: "目的", cell: (r) => <Link href={`/treasury/collections/${r.id}`}><strong>{r.purpose}</strong></Link> },
            { label: "活動日", cell: (r) => dateText(r.activity_date) },
            { label: "1人あたり", numeric: true, cell: (r) => yenText(r.amount_per_person) },
            { label: "予定総額", numeric: true, cell: (r) => yenText(r.planned_total) },
            { label: "確認済み総額", numeric: true, cell: (r) => yenText(r.confirmed_total) },
            { label: "未払い", numeric: true, cell: (r) => `${r.unpaid_count}人` },
            { label: "報告済み", numeric: true, cell: (r) => `${r.reported_count}人` },
            { label: "確認済み", numeric: true, cell: (r) => `${r.confirmed_count}人` },
          ]}
        />
      </Card>
      <Pager page={page} hasNext={all.length > PAGE_SIZE} href={(p) => `/treasury/collections?page=${p}`} />
    </Page>
  );
}
