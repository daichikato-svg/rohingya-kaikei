import { Card } from "@/components/ui/card";
import { Grid } from "@/components/ui/layout";
import type { ReportSummary } from "@/lib/reports";
import { BalanceLine, CategoryPie, IncomeExpenseBars } from "./charts";

/** 報告と収支の画面で共通のグラフ。数字はすべて report_summary / report_yearly の結果をそのまま使う */
export function ReportCharts({ summary, yearly }: { summary: ReportSummary; yearly: { year: number; income: number; expense: number }[] }) {
  const byMonth = summary.months.length > 1;
  const label = (m: string) => (summary.months.length > 12 ? `${m.slice(2, 4)}/${Number(m.slice(5))}` : `${Number(m.slice(5))}月`);
  return (
    <Grid>
      <Card title="収入の内訳"><CategoryPie label="収入" data={summary.income_by_category} /></Card>
      <Card title="支出の内訳"><CategoryPie label="支出" data={summary.expense_by_category} /></Card>
      {/* 1か月だけの期間では、棒1本・点1つのグラフになるので出さない（数字は上の表にある） */}
      {byMonth && <Card title="月別の収入と支出"><IncomeExpenseBars label="月別の収入と支出" data={summary.months.map((m) => ({ ...m, label: label(m.month) }))} /></Card>}
      <Card title="年度別の収入と支出"><IncomeExpenseBars label="年度別の収入と支出" data={yearly.map((y) => ({ ...y, label: `${y.year}年度` }))} /></Card>
      {byMonth && <Card title="残高の推移（現金ベース）"><BalanceLine label="月末の残高の推移（現金ベース）" data={summary.months.map((m) => ({ balance: m.balance, label: label(m.month) }))} /></Card>}
    </Grid>
  );
}
