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

/**
 * mobile：スマホでの見せ方（PCの表は変わらない）
 * - "title"：1行目に大きく出す主な項目（詳細画面へのリンクなど）。金額（numeric）は1行目の右に出る
 * - "hidden"：スマホでは出さない項目。詳細画面で見られるものだけにする（詳細画面がない表は DataTable の more を使う）
 * どの列にも mobile がない表は、これまでどおり全項目を「項目名：値」で縦に並べる
 */
export type Column<T> = { label: string; cell: (row: T) => ReactNode; numeric?: boolean; mobile?: "title" | "hidden" };

/**
 * PCでは表、スマホでは1行を1枚のカードとして表示する。
 * 列に mobile を付けると、スマホでは主な項目だけの1〜2行にする（1行目：title と金額、2行目：残りの項目を小さく）。
 * more：行の詳細画面がない表で、スマホで隠した項目を「詳しく」を開いて見られるようにする。
 * mobileTable：列の少ない表（月ごとの内訳など）を、スマホでも横に並べた表のまま出す。
 */
export function DataTable<T>({ rows, columns, rowKey, empty, more, mobileTable }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty: string; more?: boolean; mobileTable?: boolean }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const compact = columns.some((c) => c.mobile);
  const hasHidden = columns.some((c) => c.mobile === "hidden");
  return (
    <table className={cn(styles.table, mobileTable ? styles.fixed : styles.cards, compact && styles.compact)}>
      <thead>
        <tr>{columns.map((c) => <th key={c.label} scope="col" className={cn(c.numeric && styles.numeric)}>{c.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((c) => (
              <td key={c.label} data-label={c.label} className={cn(c.numeric && styles.numeric, compact && (c.mobile === "title" ? styles.title : c.mobile === "hidden" ? styles.secondary : !c.numeric && styles.meta))}>
                {more && hasHidden && c.mobile === "title" ? (
                  <>
                    <span>{c.cell(row)}</span>
                    {/* 開くと、同じ行の隠した項目を CSS で出す（:has） */}
                    <details className={styles.more}>
                      <summary>詳しく</summary>
                    </details>
                  </>
                ) : c.cell(row)}
              </td>
            ))}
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
