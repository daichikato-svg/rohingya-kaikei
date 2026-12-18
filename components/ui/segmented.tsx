import Link from "next/link";
import { cn } from "@/lib/utils";
import styles from "./segmented.module.css";

export function Segmented({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav className={styles.group} aria-label={label}>
      {items.map((i) => <Link key={i.label} href={i.href} className={cn(styles.item, i.active && styles.active)} aria-current={i.active ? "true" : undefined}>{i.label}</Link>)}
    </nav>
  );
}
