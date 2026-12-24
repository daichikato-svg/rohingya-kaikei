"use client";

import { Input } from "@/components/ui/input";
import { Field } from "./field";
import styles from "./otp-field.module.css";

/** 認証アプリの6桁のコード */
export function OtpField({ label = "認証コード", autoFocus }: { label?: string; autoFocus?: boolean }) {
  return (
    <Field name="code" label={label} required>
      {(p) => <Input {...p} className={styles.otp} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" autoFocus={autoFocus} />}
    </Field>
  );
}
