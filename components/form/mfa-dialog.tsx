"use client";

import { useState, useTransition } from "react";
import { verifyTotp } from "@/app/(auth)/mfa/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { NETWORK_ERROR } from "@/lib/shown-error";
import { FieldErrors } from "./field";
import { OtpField } from "./otp-field";
import styles from "./action-form.module.css";

/** 30分以上操作がなかったときに、操作の途中で認証コードを確認する */
export function MfaDialog({ open, onClose, onVerified }: { open: boolean; onClose: () => void; onVerified: () => void }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  // 前回のエラーを、次に開いたときに残さない
  const close = () => {
    setError("");
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} title="認証コードの入力" description="認証アプリに表示されている6桁のコードを入力してください。">
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const form = new FormData(e.currentTarget);
          start(async () => {
            let result: Awaited<ReturnType<typeof verifyTotp>>;
            try {
              result = await verifyTotp(form);
            } catch {
              // 通信の失敗をそのままにすると、画面全体がエラー表示に置き換わってしまう
              result = { ok: false, error: NETWORK_ERROR };
            }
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
          <Button type="button" variant="outline" onClick={close}>やめる</Button>
          <Button type="submit" disabled={pending}>{pending ? "確認中…" : "確認する"}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
