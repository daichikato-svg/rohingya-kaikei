"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { yenText } from "@/lib/format";
import styles from "./charts.module.css";

// 色の見分けやすさ（色覚の違いを含む）を確認済みの組み合わせと順番。順番を変えない
const INCOME = "var(--chart-1)";
const EXPENSE = "var(--chart-2)";
const SLICES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)", "var(--chart-7)"];

const axisYen = (v: number) => (Math.abs(v) >= 10_000 ? `${(v / 10_000).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万` : v.toLocaleString("ja-JP"));
// 文字の大きさや色は charts.module.css で指定する（tsx に style を書かない）
const axis = { tickLine: false, axisLine: false } as const;
// 12か月までは、すべての月の目盛りを出す（自動で間引くと、スマホの幅で「10月」「12月」が消え、どの月の棒か分からなくなる）。
// 「10月11月12月」が詰まって読みにくいので、目盛りは数字だけにする（ツールチップと読み上げ用の表は「4月」のまま）
const xTicks = (count: number) => ({ interval: count <= 12 ? 0 : ("preserveEnd" as const), minTickGap: 4, tickFormatter: (v: string) => v.replace(/^(\d+)月$/, "$1") });
const tooltip = { formatter: (v: unknown) => yenText(Number(v)), wrapperClassName: styles.tooltip };
const legend = { iconSize: 10, formatter: (v: string) => <span className={styles.legend}>{v}</span> };

type Category = { name: string; amount: number };

/** 8つ以上の区分は、色を使い回さずに残りをまとめる */
function fold(data: Category[]) {
  if (data.length <= SLICES.length) return data;
  const head = data.slice(0, SLICES.length - 1);
  return [...head, { name: "残りの区分の合計", amount: data.slice(head.length).reduce((s, d) => s + d.amount, 0) }];
}

export function CategoryPie({ data, label }: { data: Category[]; label: string }) {
  const rows = fold(data);
  const total = rows.reduce((s, d) => s + d.amount, 0);
  if (total <= 0) return <p className={styles.empty}>この期間の{label}はありません</p>;
  return (
    <div className={styles.pie}>
      <div className={styles.pieChart}>
        <ResponsiveContainer width="100%" height={190} className={styles.chart}>
          <PieChart>
            <Pie data={rows} dataKey="amount" nameKey="name" innerRadius="55%" outerRadius="95%" startAngle={90} endAngle={-270} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
              {rows.map((d, i) => <Cell key={d.name} fill={SLICES[i]} />)}
            </Pie>
            <Tooltip {...tooltip} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <table className={styles.legendTable} aria-label={`${label}の内訳`}>
        <tbody>
          {rows.map((d, i) => (
            <tr key={d.name}>
              <td><i className={styles[`slice${i + 1}`]} aria-hidden />{d.name}</td>
              <td>{yenText(d.amount)}</td>
              <td>{Math.round((d.amount / total) * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** スクリーンリーダー向けに、グラフと同じ数字を表にする（画面には出さない） */
function DataTableForReader<T extends { label: string }>({ caption, rows, columns }: { caption: string; rows: T[]; columns: [string, (row: T) => number][] }) {
  return (
    <table className={styles.srOnly}>
      <caption>{caption}</caption>
      <thead>
        <tr><th scope="col">期間</th>{columns.map(([name]) => <th key={name} scope="col">{name}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}><th scope="row">{r.label}</th>{columns.map(([name, value]) => <td key={name}>{yenText(value(r))}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

export function IncomeExpenseBars({ data, label }: { data: { label: string; income: number; expense: number }[]; label: string }) {
  if (data.every((d) => d.income === 0 && d.expense === 0)) return <p className={styles.empty}>この期間の収入・支出はありません</p>;
  return (
    <>
      <DataTableForReader caption={label} rows={data} columns={[["収入", (d) => d.income], ["支出", (d) => d.expense]]} />
      <ResponsiveContainer width="100%" height={240} className={styles.chart}>
        <BarChart data={data} barGap={2} margin={{ left: 0, right: 4, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" {...axis} {...xTicks(data.length)} />
          <YAxis {...axis} width={48} tickFormatter={axisYen} />
          <Tooltip {...tooltip} cursor={{ fill: "var(--muted)" }} />
          <Legend {...legend} />
          <Bar dataKey="income" name="収入" fill={INCOME} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
          <Bar dataKey="expense" name="支出" fill={EXPENSE} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

export function BalanceLine({ data, label }: { data: { label: string; balance: number }[]; label: string }) {
  return (
    <>
      <DataTableForReader caption={label} rows={data} columns={[["月末の残高", (d) => d.balance]]} />
      <ResponsiveContainer width="100%" height={220} className={styles.chart}>
        <LineChart data={data} margin={{ left: 0, right: 12, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" {...axis} {...xTicks(data.length)} />
          <YAxis {...axis} width={48} tickFormatter={axisYen} />
          <Tooltip {...tooltip} cursor={{ stroke: "var(--ring)" }} />
          <Line type="linear" dataKey="balance" name="月末の残高" stroke={INCOME} strokeWidth={2} dot={{ r: 4, fill: INCOME, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}
