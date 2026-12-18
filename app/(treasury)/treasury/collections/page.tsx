import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { dateText, yenText } from "@/lib/format";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "500円徴収の管理" };

export default async function TreasuryCollectionsPage() {
  await requireTreasurer();
  const rows = must(await (await createClient()).rpc("collection_stats"));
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
    </Page>
  );
}
