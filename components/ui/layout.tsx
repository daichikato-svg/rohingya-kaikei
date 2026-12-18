import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./layout.module.css";

export function Page({ title, back, action, children, narrow }: { title: string; back?: { href: string; label: string }; action?: ReactNode; children: ReactNode; narrow?: boolean }) {
  return (
    <div className={cn(styles.page, narrow && styles.narrow)}>
      <header className={styles.header}>
        {back && (
          <Link href={back.href} className={styles.back}>
            <ChevronLeft aria-hidden />
            {back.label}
          </Link>
        )}
        <div className={styles.headline}>
          <h1 className={styles.title}>{title}</h1>
          {action}
        </div>
      </header>
      {children}
    </div>
  );
}

export const Stack = ({ children, tight }: { children: ReactNode; tight?: boolean }) => <div className={cn(styles.stack, tight && styles.tight)}>{children}</div>;
export const Row = ({ children, between }: { children: ReactNode; between?: boolean }) => <div className={cn(styles.row, between && styles.between)}>{children}</div>;
export const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) => <div className={cn(styles.grid, styles[`cols${cols}`])}>{children}</div>;
/** スマホでは縦に並び、PCでは本文と操作欄の2列になる */
export const Split = ({ main, side }: { main: ReactNode; side: ReactNode }) => (
  <div className={styles.split}>
    <div className={styles.stack}>{main}</div>
    <div className={styles.stack}>{side}</div>
  </div>
);
export const Muted = ({ children }: { children: ReactNode }) => <p className={styles.muted}>{children}</p>;
/** 利用者が入力した文章。改行をそのまま表示する */
export const UserText = ({ children }: { children: ReactNode }) => <p className={styles.userText}>{children}</p>;
