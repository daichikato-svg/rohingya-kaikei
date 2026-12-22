import type { Metadata } from "next";
import Link from "next/link";
import { ReportCharts } from "@/components/charts/report-charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, Pager, Stat } from "@/components/ui/data";
import { Filter, FilterItem } from "@/components/ui/filter";
import { Input, Select } from "@/components/ui/input";
import { Grid, Muted, Page, Row } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { dateText, fiscalYearText, isMonth, monthRange, todayJst, yenText } from "@/lib/format";
import { sourceLabel } from "@/lib/labels";
import { getReversedIds, TXN_COLUMNS, txnTitle } from "@/lib/ledger";
import { pageRange, pageRows, parsePage } from "@/lib/paging";
import { must } from "@/lib/queries";
import { getFiscalYear, getReportSummary, getYearly } from "@/lib/reports";
import { readSearch, toQuery, type Search } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "収支" };

export default async function LedgerPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const q = await readSearch(searchParams);
  const page = parsePage(q.page);
  const supabase = await createClient();
  let query = supabase.from("accounting_transactions").select(TXN_COLUMNS);
  if (q.direction === "income" || q.direction === "expense") query = query.eq("direction", q.direction);
  if (isMonth(q.month)) {
    const [from, to] = monthRange(q.month);
    query = query.gte("txn_date", from).lt("txn_date", to);
  }
  const fy = await getFiscalYear(todayJst());
  const [result, summary, yearly] = await Promise.all([
    query.order("txn_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(...pageRange(page)),
    getReportSummary(fy.from, fy.to, "cash"),
    getYearly(fy.year, 5, "cash"),
  ]);
  const { rows, hasNext } = pageRows(must(result));
  const reversed = await getReversedIds(supabase, rows.map((r) => r.id));
  const filtered = !!(q.direction || q.month);
  return (
    <Page title="収支" action={<Row><Button asChild><Link href="/treasury/ledger/new?type=income">収入を登録</Link></Button><Button asChild variant="outline"><Link href="/treasury/ledger/new?type=expense">支出を登録</Link></Button></Row>}>
      <Muted>{fiscalYearText(fy.year, fy.from, fy.to)}・現金収支ベース</Muted>
      <Grid cols={4}>
        <Stat label="期首残高" value={yenText(summary.opening_balance)} note={summary.opening_registered ? undefined : "未登録（設定から登録）"} href={summary.opening_registered ? undefined : "/treasury/settings"} />
        <Stat label="収入総額" value={yenText(summary.income_total)} />
        <Stat label="支出総額" value={yenText(summary.expense_total)} />
        <Stat label="現在の残高" value={yenText(summary.closing_balance)} />
      </Grid>
      <Filter active={filtered} clearHref="/treasury/ledger">
        <FilterItem label="種類">
          <Select name="direction" defaultValue={q.direction ?? ""}><option value="">すべて</option><option value="income">収入</option><option value="expense">支出</option></Select>
        </FilterItem>
        <FilterItem label="年月"><Input type="month" name="month" defaultValue={q.month} /></FilterItem>
      </Filter>
      <Card title="会計台帳">
        <DataTable rows={rows} rowKey={(r) => r.id} empty={filtered ? "条件に合う取引はありません" : "取引はまだありません"} columns={[
          { label: "日付", cell: (r) => dateText(r.txn_date) },
          { label: "内容", mobile: "title", cell: (r) => <Link href={`/treasury/ledger/${r.id}`}><strong>{txnTitle(r)}</strong></Link> },
          { label: "区分", mobile: "hidden", cell: (r) => r.categories.name },
          { label: "種類", cell: (r) => <Row>{sourceLabel[r.source]}{r.source !== "reversal" && reversed.has(r.id) && <Badge>取消・訂正済み</Badge>}</Row> },
          { label: "収入", numeric: true, cell: (r) => (r.direction === "income" ? yenText(r.signed_amount) : null) },
          { label: "支出", numeric: true, cell: (r) => (r.direction === "expense" ? yenText(r.signed_amount) : null) },
        ]} />
      </Card>
      <Pager page={page} hasNext={hasNext} href={(p) => toQuery({ ...q, page: String(p) })} />
      <ReportCharts summary={summary} yearly={yearly} />
    </Page>
  );
}
