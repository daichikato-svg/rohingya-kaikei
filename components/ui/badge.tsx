import type { ReactNode } from "react";
import type { Tone } from "@/lib/labels";
import { cn } from "@/lib/utils";
import styles from "./badge.module.css";

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn(styles.badge, styles[tone])}>{children}</span>;
}
export function StatusBadge({ status }: { status: { text: string; tone: Tone } }) {
  return <Badge tone={status.tone}>{status.text}</Badge>;
}
