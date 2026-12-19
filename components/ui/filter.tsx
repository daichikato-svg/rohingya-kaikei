import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "./button";
import styles from "./filter.module.css";

/** 一覧の絞り込み。条件はURLに入るので、戻る操作や共有でも保たれる。clearHref は条件を外した一覧のURL */
export function Filter({ children, active, clearHref }: { children: ReactNode; active: boolean; clearHref: string }) {
  return (
    <details className={styles.filter} open={active}>
      <summary>絞り込み{active && "（適用中）"}</summary>
      <form method="get" className={styles.form}>
        {children}
        <div className={styles.actions}>
          <Button type="submit" variant="secondary">絞り込む</Button>
          {active && <Button asChild variant="ghost"><Link href={clearHref}>条件をクリア</Link></Button>}
        </div>
      </form>
    </details>
  );
}
export function FilterItem({ label, children }: { label: string; children: ReactNode }) {
  return <label className={styles.item}><span>{label}</span>{children}</label>;
}
