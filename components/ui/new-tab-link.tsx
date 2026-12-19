import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./new-tab-link.module.css";

/** 新しいタブで開くリンク。開くことを見た目（アイコン）と読み上げの両方で伝える */
export function NewTabLink({ href, children, className, icon = true }: { href: string; children: ReactNode; className?: string; icon?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cn(icon && styles.link, className)}>
      {children}
      {icon && <ExternalLink aria-hidden className={styles.icon} />}
      <span className={styles.note}>（新しいタブで開きます）</span>
    </a>
  );
}
