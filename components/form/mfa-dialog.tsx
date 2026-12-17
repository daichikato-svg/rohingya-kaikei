"use client";

import { useState, useTransition } from "react";
import { verifyTotp } from "@/app/(auth)/mfa/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Field, FieldErrors } from "./field";
import { Input } from "@/components/ui/input";
import styles from "./action-form.module.css";

/** 30分以上操作がなかったときに、操作の途中で認証コードを確認する */
export function MfaDialog({ open, onClose, onVerified }: { open: boolean; onClose: () => void; onVerified: () => void }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="認証コードの入力" description="認証アプリに表示されている6桁のコードを入力してください。">
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const form = new FormData(e.currentTarget);
          start(async () => {
            const result = await verifyTotp(form);
            if (result.ok) {
              setError("");
              onVerified();
            } else setError(result.error);
          });
        }}
      >
        <FieldErrors value={{ code: error }}>
          <Field name="code" label="認証コード" required>
            {(p) => <Input {...p} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus />}
          </Field>
        </FieldErrors>
        <DialogActions>
          <Button type="button" variant="outline" onClick={onClose}>やめる</Button>
          <Button type="submit" disabled={pending}>{pending ? "確認中…" : "確認する"}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
