"use client";

import { useState, useTransition } from "react";
import { verifyTotp } from "@/app/(auth)/mfa/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { FieldErrors } from "./field";
import { OtpField } from "./otp-field";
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
          <OtpField autoFocus />
        </FieldErrors>
        <DialogActions>
          <Button type="button" variant="outline" onClick={onClose}>やめる</Button>
          <Button type="submit" disabled={pending}>{pending ? "確認中…" : "確認する"}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
