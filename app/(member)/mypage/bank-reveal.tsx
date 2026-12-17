"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { BankDetails } from "@/components/bank/bank-details";
import { Button } from "@/components/ui/button";
import type { BankAccount } from "@/lib/crypto/bank";
import { revealMyBankAccount } from "./actions";

export function BankReveal() {
  const [account, setAccount] = useState<BankAccount | null>(null);
  const [pending, start] = useTransition();
  if (account) return <><BankDetails account={account} /><Button variant="ghost" onClick={() => setAccount(null)}>隠す</Button></>;
  return (
    <Button
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await revealMyBankAccount();
          if (r.ok) setAccount(r.account);
          else toast.error(r.error);
        })
      }
    >
      登録内容をすべて表示する
    </Button>
  );
}
