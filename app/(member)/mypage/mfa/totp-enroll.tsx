"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { verifyTotp } from "@/app/(auth)/mfa/actions";
import { ActionForm } from "@/components/form/action-form";
import { toastError } from "@/components/form/login-again";
import { OtpField } from "@/components/form/otp-field";
import { Button } from "@/components/ui/button";
import { NETWORK_ERROR } from "@/lib/shown-error";
import { startTotpEnrollment } from "../actions";
import styles from "./totp-enroll.module.css";

export function TotpEnroll() {
  const [factor, setFactor] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [pending, start] = useTransition();
  if (!factor)
    return (
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            try {
              const r = await startTotpEnrollment();
              if (r.ok) setFactor(r);
              else toastError(r);
            } catch {
              toast.error(NETWORK_ERROR);
            }
          })
        }
      >
        {pending ? "準備中…" : "登録を始める"}
      </Button>
    );
  return (
    <>
      <div className={styles.qr}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={factor.qr} alt="認証アプリで読み取るQRコード" width={200} height={200} />
        <p>読み取れないときは、このキーを認証アプリに入力してください。</p>
        <code>{factor.secret}</code>
      </div>
      <ActionForm action={verifyTotp} hidden={{ factorId: factor.factorId }} submitLabel="登録する">
        <OtpField label="認証アプリに表示された6桁のコード" />
      </ActionForm>
    </>
  );
}
