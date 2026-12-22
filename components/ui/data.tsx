import { Inbox, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./data.module.css";

/** 見出し付きの数字。href を渡すと一覧へのリンクになる */
export function Stat({ label, value, note, tone, href }: { label: string; value: ReactNode; note?: string; tone?: "success" | "danger" | "warning"; href?: string }) {
  const body = (
    <>
      <span className={styles.statLabel}>{label}</span>
      <span className={cn(styles.statValue, tone && styles[tone])}>{value}</span>
      {note && <span className={styles.statNote}>{note}</span>}
    </>
  );
  return href ? <Link href={href} className={cn(styles.stat, styles.statLink)}>{body}</Link> : <div className={styles.stat}>{body}</div>;
}

export function Details({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className={styles.details}>
      {items.map(([label, value]) => (
        <div key={label} className={styles.detail}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className={styles.empty}>
      <Inbox aria-hidden />
      <p>{children}</p>
    </div>
  );
}

export function Alert({ tone = "info", title, children }: { tone?: "info" | "warning" | "danger"; title?: string; children?: ReactNode }) {
  const Icon = tone === "info" ? Info : TriangleAlert;
  return (
    <div className={cn(styles.alert, styles[`alert-${tone}`])} role={tone === "info" ? undefined : "alert"}>
      <Icon aria-hidden />
      <div>
        {title && <p className={styles.alertTitle}>{title}</p>}
        {children}
      </div>
    </div>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <ul className={styles.list}>{children}</ul>;
}
/** asideNote は aside（金額など）の下に小さく添える文 */
export function ListLink({ href, title, meta, aside, asideNote, badge, unread, prefetch }: { href: string; title: ReactNode; meta?: ReactNode; aside?: ReactNode; asideNote?: ReactNode; badge?: ReactNode; unread?: boolean; prefetch?: boolean }) {
  return (
    <li>
      <Link href={href} prefetch={prefetch} className={cn(styles.item, unread && styles.unread)}>
        <span className={styles.itemMain}>
          <span className={styles.itemTitle}>{title}</span>
          {meta && <span className={styles.itemMeta}>{meta}</span>}
        </span>
        <span className={styles.itemAside}>
          {aside && <span className={styles.amount}>{aside}</span>}
          {asideNote && <span className={styles.itemMeta}>{asideNote}</span>}
          {badge}
        </span>
      </Link>
    </li>
  );
}

export type Column<T> = { label: string; cell: (row: T) => ReactNode; numeric?: boolean };
/** PCでは表、スマホでは1行を1枚のカードとして表示する */
export function DataTable<T>({ rows, columns, rowKey, empty }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <table className={styles.table}>
      <thead>
        <tr>{columns.map((c) => <th key={c.label} scope="col" className={cn(c.numeric && styles.numeric)}>{c.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((c) => <td key={c.label} data-label={c.label} className={cn(c.numeric && styles.numeric)}>{c.cell(row)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Pager({ page, hasNext, href }: { page: number; hasNext: boolean; href: (page: number) => string }) {
  if (page === 1 && !hasNext) return null;
  return (
    <nav className={styles.pager} aria-label="ページ">
      {page > 1 ? <Link href={href(page - 1)}>← 前へ</Link> : <span />}
      <span aria-current="page">{page}ページ目</span>
      {hasNext ? <Link href={href(page + 1)}>次へ →</Link> : <span />}
    </nav>
  );
}
