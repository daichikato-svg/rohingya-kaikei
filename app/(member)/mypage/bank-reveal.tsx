"use client";

import { RevealedBank, useBankReveal } from "@/components/bank/bank-reveal";
import { Button } from "@/components/ui/button";
import { revealMyBankAccount } from "./actions";

export function BankReveal() {
  const { account, pending, reveal, hide } = useBankReveal(revealMyBankAccount);
  if (account) return <RevealedBank account={account} onHide={hide} />;
  return (
    <Button variant="ghost" disabled={pending} onClick={reveal}>
      {pending ? "表示中…" : "登録内容をすべて表示する"}
    </Button>
  );
}
