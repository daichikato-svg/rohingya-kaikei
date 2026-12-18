import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Pager } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateText, yenText } from "@/lib/format";
import { expenseStatus } from "@/lib/labels";
import { PAGE_SIZE, pageRange, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "経費申請" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const viewer = await requireMember();
  const page = parsePage((await searchParams).page);
  const supabase = await createClient();
  const rows = must(
    await supabase.from("expense_requests").select("id, used_on, requested_amount, project_name, status, categories(name)").eq("applicant_id", viewer.id).is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(...pageRange(page)),
  );
  return (
    <Page title="経費申請" action={<Button asChild><Link href="/expenses/new">新しく申請する</Link></Button>}>
      <Card title="自分の申請">
        {rows.length ? (
          <List>
            {rows.slice(0, PAGE_SIZE).map((e) => (
              <ListLink key={e.id} href={`/expenses/${e.id}`} title={e.project_name ?? e.categories.name} meta={`利用日 ${dateText(e.used_on)}`} aside={yenText(e.requested_amount)} badge={<StatusBadge status={expenseStatus[e.status]} />} />
            ))}
          </List>
        ) : (
          <Empty>申請はまだありません。立て替えた経費を申請できます。</Empty>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} href={(p) => `/expenses?page=${p}`} />
    </Page>
  );
}
