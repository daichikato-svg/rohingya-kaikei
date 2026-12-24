import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./card.module.css";

export function Card({ title, action, children, className, ...props }: Omit<ComponentProps<"section">, "title"> & { title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cn(styles.card, className)} {...props}>
      {(title || action) && (
        <div className={styles.header}>
          {title && <h2 className={styles.title}>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
