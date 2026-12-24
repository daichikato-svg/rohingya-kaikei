"use client";

import { useState } from "react";
import { toastError } from "@/components/form/login-again";
import { MfaDialog } from "@/components/form/mfa-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, Details } from "@/components/ui/data";
import { Muted } from "@/components/ui/layout";
import { revealBankAccount } from "./actions";
import { RevealedBank, useBankReveal } from "./bank-reveal";

/** 会計担当者向けの口座表示。普段は末尾4桁だけ */
export function BankCard({ userId, last4 }: { userId: string; last4: string | null }) {
  const [mfa, setMfa] = useState(false);
  const { account, pending, reveal, hide } = useBankReveal(
    () => revealBankAccount(userId),
    (r) => (r.needMfa ? setMfa(true) : toastError(r)),
  );
  return (
    <Card title="振込先口座" action={last4 ? <Badge tone="success">登録済み</Badge> : <Badge tone="danger">未登録</Badge>}>
      {!last4 ? (
        <Alert tone="warning">口座が登録されるまで承認できません。</Alert>
      ) : account ? (
        <RevealedBank account={account} onHide={hide} />
      ) : (
        <>
          <Details items={[["口座番号", `••••${last4}`]]} />
          <Button variant="outline" disabled={pending} onClick={reveal}>{pending ? "表示中…" : "すべて表示する"}</Button>
          <Muted>表示すると操作履歴に残ります。</Muted>
        </>
      )}
      <MfaDialog open={mfa} onClose={() => setMfa(false)} onVerified={() => { setMfa(false); reveal(); }} />
    </Card>
  );
}
