import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import styles from "./input.module.css";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(styles.control, className)} {...props} />;
}
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={3} className={cn(styles.control, styles.textarea, className)} {...props} />;
}
export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(styles.control, styles.select, className)} {...props} />;
}
export function Checkbox({ label, className, ...props }: Omit<ComponentProps<"input">, "type"> & { label: React.ReactNode }) {
  return (
    <label className={cn(styles.checkRow, className)}>
      <input type="checkbox" className={styles.check} {...props} />
      <span>{label}</span>
    </label>
  );
}
