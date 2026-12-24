"use client";

import { createContext, useContext, useEffect, useId, type ReactNode, type RefObject } from "react";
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

/** 入力欄の外にまとめて出すエラー（選択肢の一覧など）。id を付けて、まとまりの aria-describedby から指す */
export function FieldError({ name, id }: { name: string; id?: string }) {
  const error = useContext(FieldErrors)[name];
  // 入力欄のないエラーにも移動できるよう、フォーカスを受け取れるようにする
  return error ? <p id={id} className={styles.error} tabIndex={-1} data-field-error="">{error}</p> : null;
}

/** 入力エラーが出たら、最初のエラーの欄に移動する（スマホでは画面の外のエラーに気づきにくいため） */
export function useFocusFirstError(form: RefObject<HTMLFormElement | null>, fields: Record<string, string>) {
  useEffect(() => {
    if (!Object.keys(fields).length) return;
    const target = form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-field-error]');
    target?.focus();
    target?.scrollIntoView({ block: "center" });
  }, [form, fields]);
}
