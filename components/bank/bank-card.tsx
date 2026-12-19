"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { toastError } from "@/components/form/login-again";
import { MfaDialog } from "@/components/form/mfa-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, Details } from "@/components/ui/data";
import { Muted } from "@/components/ui/layout";
import type { BankAccount } from "@/lib/crypto/bank";
import { revealBankAccount } from "./actions";
import { BankDetails } from "./bank-details";

/** 会計担当者向けの口座表示。普段は末尾4桁だけ */
export function BankCard({ userId, last4 }: { userId: string; last4: string | null }) {
  const [account, setAccount] = useState<BankAccount | null>(null);
  const [mfa, setMfa] = useState(false);
  const [pending, start] = useTransition();
  const reveal = () =>
    start(async () => {
      try {
        const r = await revealBankAccount(userId);
        if (r.ok) setAccount(r.account);
        else if (r.needMfa) setMfa(true);
        else toastError(r);
      } catch {
        toast.error("通信に失敗しました。電波の良い場所でもう一度お試しください");
      }
    });
  return (
    <Card title="振込先口座" action={last4 ? <Badge tone="success">登録済み</Badge> : <Badge tone="danger">未登録</Badge>}>
      {!last4 ? (
        <Alert tone="warning">口座が登録されるまで承認できません。</Alert>
      ) : account ? (
        <><BankDetails account={account} /><Button variant="ghost" onClick={() => setAccount(null)}>隠す</Button></>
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
