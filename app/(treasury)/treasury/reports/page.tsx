import type { Metadata } from "next";
import Link from "next/link";
import { ReportCharts } from "@/components/charts/report-charts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, DataTable, Details, Stat } from "@/components/ui/data";
import { FilterItem } from "@/components/ui/filter";
import { Input } from "@/components/ui/input";
import { Grid, Muted, Page } from "@/components/ui/layout";
import { Segmented } from "@/components/ui/segmented";
import { requireTreasurer } from "@/lib/auth";
import { dateText, monthText, yenText } from "@/lib/format";
import { getReportDetails, getReportSummary, getYearly } from "@/lib/reports";
import { readSearch, toQuery, type Search } from "@/lib/search";
import { readPeriod } from "./period";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "会計報告" };

/** 「（2026年4月〜2027年3月）」を「〜」のあとでだけ折り返せるようにする */
function periodParts(title: string) {
  const [from, to] = `（${title.split("（")[1]}`.split("〜");
  return <><span className={styles.nowrap}>{from}〜</span><wbr /><span className={styles.nowrap}>{to}</span></>;
}

export default async function ReportsPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const p = await readPeriod(await readSearch(searchParams));
  const [s, d, yearly] = await Promise.all([getReportSummary(p.from, p.to, p.basis), getReportDetails(p.from, p.to, p.basis), getYearly(p.year, 5, p.basis)]);
  const cash = p.basis === "cash";
  const base = { mode: p.mode, basis: p.basis };
  const here = p.mode === "month" ? { month: p.from } : p.mode === "year" ? { year: String(p.year) } : { from: p.from, to: p.to };

  return (
    <Page title="会計報告">
      <div className={styles.controls}>
        <Segmented label="期間の種類" items={[
          { label: "月次", href: toQuery({ mode: "month", basis: p.basis }), active: p.mode === "month" },
          { label: "任意期間", href: toQuery({ mode: "range", basis: p.basis }), active: p.mode === "range" },
          { label: "年次", href: toQuery({ mode: "year", basis: p.basis }), active: p.mode === "year" },
        ]} />
        <Segmented label="集計の基準" items={[
          { label: "現金収支ベース", href: toQuery({ ...base, ...here, basis: "cash" }), active: cash },
          { label: "活動・経費ベース", href: toQuery({ ...base, ...here, basis: "activity" }), active: !cash },
        ]} />
      </div>

      {p.mode === "range" ? (
        <form method="get" className={styles.range}>
          <input type="hidden" name="mode" value="range" />
          <input type="hidden" name="basis" value={p.basis} />
          <FilterItem label="開始月"><Input type="month" name="from" defaultValue={p.from} required /></FilterItem>
          <FilterItem label="終了月"><Input type="month" name="to" defaultValue={p.to} required /></FilterItem>
          <Button type="submit" variant="secondary">表示する</Button>
        </form>
      ) : (
        <div className={styles.switcher}>
          <Button asChild variant="outline" size="sm"><Link href={toQuery({ ...base, ...p.prev })}>← {p.mode === "month" ? "前月" : "前年度"}</Link></Button>
          {/* 年次は「（2026年4月〜2027年3月）」を2行目にして、スマホで「4」と「月」の間などで折り返さないようにする */}
          <strong>{p.title.split("（")[0]}{p.title.includes("（") && <span className={styles.titleSub}>{periodParts(p.title)}</span>}</strong>
          <Button asChild variant="outline" size="sm"><Link href={toQuery({ ...base, ...p.next })}>{p.mode === "month" ? "翌月" : "翌年度"} →</Link></Button>
        </div>
      )}

      <Alert title={cash ? "現金収支ベースで表示しています" : "活動・経費ベースで表示しています"}>
        {cash ? "収入は入金を確認した日、支出は振込日・支払日で集計しています。" : "徴収は活動日、経費は利用日（金額は承認額）で集計しています。手動の収入・支出は入金日・支払日です。"}
      </Alert>

      <Grid cols={3}>
        <Stat label="収入総額" value={yenText(s.income_total)} note={`${s.income_count}件`} />
        <Stat label="支出総額" value={yenText(s.expense_total)} />
        <Stat label="収支（収入−支出）" value={yenText(s.net)} tone={s.net < 0 ? "danger" : undefined} />
      </Grid>
      <Grid cols={2}>
        <Stat label="期首残高" value={yenText(s.opening_balance)} note={s.opening_registered ? "繰越金を含む" : "この年度の期首残高は未登録"} />
        <Stat label="期末残高" value={yenText(s.closing_balance)} />
      </Grid>
      <Muted>残高は、どちらの基準でも実際のお金の動き（現金ベース）で計算しています。繰越金は収入に含めず、期首残高として扱います。</Muted>

      <Grid>
        <Card title="収入">
          <Details items={[["500円徴収", yenText(s.collection_income)], ["その他の収入", yenText(s.other_income)], ["合計", <strong key="t">{yenText(s.income_total)}</strong>]]} />
        </Card>
        <Card title="支出">
          <Details items={[[cash ? "経費の振込" : "経費（承認額）", yenText(s.request_expense)], ["手動の支出", yenText(s.manual_expense)], ["合計", <strong key="t">{yenText(s.expense_total)}</strong>]]} />
        </Card>
        <Card title="経費申請（利用日が期間内のもの）">
          <Details items={[["申請件数", `${s.request_count}件`], ["申請総額", yenText(s.requested_total)], ["承認総額", yenText(s.approved_total)], ["振込済み", yenText(s.request_paid_total)], ["振込待ち", yenText(s.pending_payment_total)]]} />
        </Card>
        {p.from !== p.to && (
          <Card title="月ごとの内訳">
            <DataTable mobileTable rows={s.months} rowKey={(m) => m.month} empty="" columns={[
              { label: "月", cell: (m) => monthText(m.month) },
              { label: "収入", numeric: true, cell: (m) => yenText(m.income) },
              { label: "支出", numeric: true, cell: (m) => yenText(m.expense) },
              { label: "月末の残高", numeric: true, cell: (m) => yenText(m.balance) },
            ]} />
          </Card>
        )}
      </Grid>

      <ReportCharts summary={s} yearly={yearly} />

      <Card title="経費申請の内訳">
        <Muted>{cash ? "期間内に振り込んだ申請です。「振込額」は期間内の分だけを数えています。" : "利用日が期間内の申請です。"}</Muted>
        <DataTable rows={d.by_type} rowKey={(r) => r.name} empty="経費はありません" columns={expenseColumns} />
      </Card>
      <Card title="会員別の経費">
        <DataTable rows={d.by_member} rowKey={(r) => r.id} empty="経費はありません" columns={expenseColumns} />
      </Card>
      <Card title="500円徴収の内訳">
        <DataTable rows={d.collections} rowKey={(r) => r.id} empty="徴収はありません" columns={[
          { label: "目的", cell: (r) => r.name },
          { label: "活動日", cell: (r) => dateText(r.activity_date) },
          { label: "確認済み", numeric: true, cell: (r) => `${r.confirmed}/${r.members}人` },
          { label: "予定総額", numeric: true, cell: (r) => yenText(r.planned) },
          { label: cash ? "期間内の入金" : "入金確認済み", numeric: true, cell: (r) => yenText(r.amount) },
        ]} />
      </Card>
    </Page>
  );
}

type Row = { name: string; count: number; requested: number; approved: number; paid: number };
const expenseColumns = [
  { label: "名前", cell: (r: Row) => r.name },
  { label: "件数", numeric: true, cell: (r: Row) => `${r.count}件` },
  { label: "申請額", numeric: true, cell: (r: Row) => yenText(r.requested) },
  { label: "承認額", numeric: true, cell: (r: Row) => yenText(r.approved) },
  { label: "振込額", numeric: true, cell: (r: Row) => yenText(r.paid) },
];
