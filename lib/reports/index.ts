import "server-only";
import { z } from "zod";
import { rpc } from "@/lib/action";

// 集計の計算はすべてDB関数にある。ここは呼び出しと型の確認だけを行い、画面側で計算し直さない。
export type Basis = "cash" | "activity";
const n = z.number();
const category = z.object({ name: z.string(), amount: n });

const summarySchema = z.object({
  income_total: n, collection_income: n, other_income: n, income_count: n,
  expense_total: n, request_expense: n, manual_expense: n,
  request_count: n, requested_total: n, approved_total: n, request_paid_total: n, pending_payment_total: n,
  net: n, opening_balance: n, opening_registered: z.boolean(), closing_balance: n,
  income_by_category: z.array(category),
  expense_by_category: z.array(category),
  months: z.array(z.object({ month: z.string(), income: n, expense: n, balance: n })),
});
export type ReportSummary = z.infer<typeof summarySchema>;

const row = z.object({ name: z.string(), count: n, requested: n, approved: n, paid: n });
const detailsSchema = z.object({
  by_type: z.array(row),
  by_member: z.array(row.extend({ id: z.string() })),
  collections: z.array(z.object({ id: z.string(), name: z.string(), activity_date: z.string(), planned: n, members: n, confirmed: n, amount: n })),
});
export type ReportDetails = z.infer<typeof detailsSchema>;
const yearlySchema = z.array(z.object({ year: n, income: n, expense: n }));

/** from・to は YYYY-MM */
export const getReportSummary = async (from: string, to: string, basis: Basis) =>
  summarySchema.parse(await rpc("report_summary", { p_from_month: `${from}-01`, p_to_month: `${to}-01`, p_basis: basis }));
export const getReportDetails = async (from: string, to: string, basis: Basis) =>
  detailsSchema.parse(await rpc("report_details", { p_from_month: `${from}-01`, p_to_month: `${to}-01`, p_basis: basis }));
export const getYearly = async (lastYear: number, years: number, basis: Basis) =>
  yearlySchema.parse(await rpc("report_yearly", { p_last_year: lastYear, p_years: years, p_basis: basis }));

export async function getFiscalYear(dateIso: string) {
  const year = await rpc("fiscal_year_of", { p_date: dateIso });
  return { year, ...(await getFiscalYearRange(year)) };
}
export async function getFiscalYearRange(year: number) {
  const [start, end] = await Promise.all([rpc("fiscal_year_start", { p_year: year }), rpc("fiscal_year_end", { p_year: year })]);
  return { from: start.slice(0, 7), to: end.slice(0, 7) };
}
