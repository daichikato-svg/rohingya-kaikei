import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Pager } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateText, yenText } from "@/lib/format";
import { memberListAmount, needsPaidTotal } from "@/lib/expense-amount";
import { expenseStatus } from "@/lib/labels";
import { pageRange, pageRows, parsePage } from "@/lib/paging";
import { getPaidTotals, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "経費申請" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const viewer = await requireMember();
  const page = parsePage((await searchParams).page);
  const supabase = await createClient();
  const { rows, hasNext } = pageRows(must(
    await supabase.from("expense_requests").select("id, used_on, requested_amount, approved_amount, project_name, status, categories(name)").eq("applicant_id", viewer.id).is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(...pageRange(page)),
  ));
  // 承認後・振込後は承認額・振込額を出すため、振込済みの額を読む（台帳は本人に見えないので DB 関数で）
  const paid = await getPaidTotals(needsPaidTotal(rows));
  return (
    <Page title="経費申請" action={<Button asChild><Link href="/expenses/new">新しく申請する</Link></Button>}>
      <Card title="自分の申請">
        {rows.length ? (
          <List>
            {rows.map((e) => {
              const { amount, note } = memberListAmount(e, paid.get(e.id));
              return <ListLink key={e.id} href={`/expenses/${e.id}`} title={e.project_name ?? e.categories.name} meta={`利用日 ${dateText(e.used_on)}`} aside={yenText(amount)} asideNote={note} badge={<StatusBadge status={expenseStatus[e.status]} />} />;
            })}
          </List>
        ) : (
          <Empty>申請はまだありません。立て替えた経費を申請できます。</Empty>
        )}
      </Card>
      <Pager page={page} hasNext={hasNext} href={(p) => `/expenses?page=${p}`} />
    </Page>
  );
}
