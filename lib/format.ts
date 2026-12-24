// 日付はすべて日本時間で扱う
const dtf = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", dateStyle: "short" });
const dateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" });
const number = new Intl.NumberFormat("ja-JP");

export const todayJst = () => dtf.format(new Date());
export const yenText = (n: number | null | undefined) =>
  n == null ? "—" : `${n < 0 ? "−" : ""}${number.format(Math.abs(n))}円`;

/** 業務日付（YYYY-MM-DD） */
export function dateText(v: string | null | undefined) {
  if (!v) return "—";
  const [y, m, d] = v.split("-");
  return `${y}/${Number(m)}/${Number(d)}`;
}
/** 操作日時（timestamptz） */
export const dateTimeText = (v: string | null | undefined) => (v ? dateTime.format(new Date(v)) : "—");

/** 月（YYYY-MM）の計算 */
export const monthText = (ym: string) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月`;
/** 年度の題名（例：2026年度（2026年4月〜2027年3月）） */
export const fiscalYearText = (year: number, from: string, to: string) => `${year}年度（${monthText(from)}〜${monthText(to)}）`;
export function addMonths(ym: string, n: number) {
  const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(i / 12)).padStart(4, "0")}-${String((i % 12) + 1).padStart(2, "0")}`;
}
/** 月（YYYY-MM）の範囲。初日（含む）と翌月の初日（含まない）を返す */
export const monthRange = (ym: string): [string, string] => [`${ym}-01`, `${addMonths(ym, 1)}-01`];
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
