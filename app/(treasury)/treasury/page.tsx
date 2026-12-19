import type { Metadata } from "next";
import { AdminShortageAlert } from "@/components/admin/admin-shortage-alert";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, List, ListLink, Stat } from "@/components/ui/data";
import { Grid, Muted, Page } from "@/components/ui/layout";
import { countActiveAdmins } from "@/lib/admins";
import { requireTreasurer } from "@/lib/auth";
import { dateText, dateTimeText, monthText, todayJst, yenText } from "@/lib/format";
import { expenseStatus } from "@/lib/labels";
import { must, mustCount } from "@/lib/queries";
import { getFiscalYear, getReportSummary } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "会計管理" };

export default async function TreasuryHome() {
  const viewer = await requireTreasurer();
  const supabase = await createClient();
  const fy = await getFiscalYear(todayJst());
  const countExpenses = (...status: ("submitted" | "reviewing" | "approved")[]) => supabase.from("expense_requests").select("id", { count: "exact", head: true }).in("status", status).is("deleted_at", null);
  const [summary, waiting, approved, stats, expenses, notices, admins] = await Promise.all([
    getReportSummary(fy.from, fy.to, "cash"),
    countExpenses("submitted", "reviewing"),
    countExpenses("approved"),
    supabase.rpc("collection_stats"),
    supabase.from("expense_requests").select("id, used_on, requested_amount, status, applicant:profiles!expense_requests_applicant_id_fkey(full_name), categories(name)").is("deleted_at", null).not("status", "in", "(draft,withdrawn)").order("last_submitted_at", { ascending: false }).order("id").limit(5),
    supabase.from("notices").select("id, title, created_at").eq("importance", "important").order("created_at", { ascending: false }).limit(3),
    countActiveAdmins(),
  ]);
  const waitingCount = mustCount(waiting);
  const approvedCount = mustCount(approved);
  const collections = must(stats);
  const sum = (key: "unpaid_count" | "reported_count") => collections.reduce((s, c) => s + c[key], 0);
  const important = must(notices);
  const recent = must(expenses);
  return (
    <Page title="概要">
      <AdminShortageAlert count={admins} viewerIsAdmin={viewer.isAdmin} />
      <Muted>{fy.year}年度（{monthText(fy.from)}〜{monthText(fy.to)}）・現金収支ベース</Muted>
      <Grid cols={4}>
        <Stat label="収入総額" value={yenText(summary.income_total)} />
        <Stat label="支出総額" value={yenText(summary.expense_total)} />
        <Stat label="収支差額" value={yenText(summary.net)} tone={summary.net < 0 ? "danger" : undefined} />
        <Stat label="現在の残高" value={yenText(summary.closing_balance)} note={summary.opening_registered ? `期首残高 ${yenText(summary.opening_balance)}` : "この年度の期首残高は未登録"} />
        <Stat label="確認待ち・確認中の申請" value={`${waitingCount}件`} href="/treasury/expenses?status=open" tone={waitingCount ? "warning" : undefined} />
        <Stat label="承認済み・振込待ち" value={`${approvedCount}件`} href="/treasury/expenses?status=approved" tone={approvedCount ? "warning" : undefined} />
        <Stat label="未払いの徴収" value={`${sum("unpaid_count")}件`} href="/treasury/collections" />
        <Stat label="送金報告済み・未確認" value={`${sum("reported_count")}件`} href="/treasury/collections" tone={sum("reported_count") ? "warning" : undefined} />
      </Grid>
      <Grid>
        <Card title="直近の経費申請">
          {recent.length ? (
            <List>
              {recent.map((e) => (
                <ListLink key={e.id} href={`/treasury/expenses/${e.id}`} title={`${e.applicant.full_name}・${e.categories.name}`} meta={`利用日 ${dateText(e.used_on)}`} aside={yenText(e.requested_amount)} badge={<StatusBadge status={expenseStatus[e.status]} />} />
              ))}
            </List>
          ) : <Empty>申請はまだありません</Empty>}
        </Card>
        <Card title="徴収の状況">
          {collections.length ? (
            <List>
              {collections.slice(0, 5).map((c) => (
                <ListLink key={c.id} href={`/treasury/collections/${c.id}`} title={c.purpose} meta={`活動日 ${dateText(c.activity_date)}・確認済み ${c.confirmed_count}人`} aside={yenText(c.confirmed_total)} badge={c.unpaid_count + c.reported_count ? <Badge tone="warning">残り{c.unpaid_count + c.reported_count}人</Badge> : <Badge tone="success">完了</Badge>} />
              ))}
            </List>
          ) : <Empty>徴収依頼はまだありません</Empty>}
        </Card>
      </Grid>
      <Card title="重要なお知らせ">
        {important.length ? <List>{important.map((n) => <ListLink key={n.id} href={`/treasury/notices/${n.id}`} title={n.title} meta={dateTimeText(n.created_at)} />)}</List> : <Empty>重要なお知らせはありません</Empty>}
      </Card>
    </Page>
  );
}
