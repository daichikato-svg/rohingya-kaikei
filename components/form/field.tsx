"use client";

import { createContext, useContext, useId, type ReactNode } from "react";
import styles from "./field.module.css";

export const FieldErrors = createContext<Record<string, string>>({});

type ControlProps = { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string; required?: boolean };

/** 見出し・必須表示・補足・エラーをまとめた入力欄 */
export function Field({ name, label, hint, required, children }: { name: string; label: string; hint?: ReactNode; required?: boolean; children: (props: ControlProps) => ReactNode }) {
  const id = useId();
  const error = useContext(FieldErrors)[name];
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        <span className={required ? styles.required : styles.optional}>{required ? "必須" : "任意"}</span>
      </label>
      {children({ id, name, "aria-invalid": !!error, "aria-describedby": error || hint ? `${id}-note` : undefined, required })}
      {error ? <p id={`${id}-note`} className={styles.error}>{error}</p> : hint && <p id={`${id}-note`} className={styles.hint}>{hint}</p>}
    </div>
  );
}

export function FieldError({ name }: { name: string }) {
  const error = useContext(FieldErrors)[name];
  return error ? <p className={styles.error}>{error}</p> : null;
}
