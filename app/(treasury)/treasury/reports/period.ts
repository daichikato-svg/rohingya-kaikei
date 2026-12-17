import { addMonths, isMonth, monthText, todayJst } from "@/lib/format";
import { getFiscalYear, getFiscalYearRange, type Basis } from "@/lib/reports";

export type Mode = "month" | "range" | "year";
export type Period = { mode: Mode; basis: Basis; from: string; to: string; year: number; title: string; prev?: Record<string, string>; next?: Record<string, string> };

/** URLの条件から集計期間を決める。おかしな値は今月・今年度に置き換える */
export async function readPeriod(q: Record<string, string>): Promise<Period> {
  const basis: Basis = q.basis === "activity" ? "activity" : "cash";
  const mode: Mode = q.mode === "year" || q.mode === "range" ? q.mode : "month";
  const today = todayJst();
  const thisMonth = today.slice(0, 7);

  if (mode === "year") {
    const current = await getFiscalYear(today);
    const requested = Number(q.year);
    const year = Number.isInteger(requested) && requested >= 2001 && requested <= 2099 ? requested : current.year;
    const range = year === current.year ? current : await getFiscalYearRange(year);
    return { mode, basis, year, from: range.from, to: range.to, title: `${year}年度（${monthText(range.from)}〜${monthText(range.to)}）`, prev: { year: String(year - 1) }, next: { year: String(year + 1) } };
  }
  if (mode === "range") {
    const current = await getFiscalYear(today);
    let from = isMonth(q.from) ? q.from : current.from;
    let to = isMonth(q.to) ? q.to : thisMonth;
    if (from > to) [from, to] = [to, from];
    if (addMonths(from, 59) < to) to = addMonths(from, 59); // 最長5年
    const { year } = await getFiscalYear(`${to}-01`);
    return { mode, basis, from, to, year, title: `${monthText(from)}〜${monthText(to)}` };
  }
  const month = isMonth(q.month) ? q.month : thisMonth;
  const { year } = await getFiscalYear(`${month}-01`);
  return { mode, basis, from: month, to: month, year, title: monthText(month), prev: { month: addMonths(month, -1) }, next: { month: addMonths(month, 1) } };
}
