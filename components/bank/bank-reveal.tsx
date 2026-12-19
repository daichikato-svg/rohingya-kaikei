"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { toastError } from "@/components/form/login-again";
import { Button } from "@/components/ui/button";
import type { BankAccount } from "@/lib/crypto/bank";
import { shownMessage } from "@/lib/shown-error";
import { BankDetails } from "./bank-details";

type Failure = { ok: false; error: string; loginUrl?: string };

/**
 * 口座の全桁表示の状態。load で取得し、失敗は onFailure（既定はエラーの通知）に渡す。
 * 通信に失敗したときは、決まった文で通知する
 */
export function useBankReveal<F extends Failure>(load: () => Promise<{ ok: true; account: BankAccount } | F>, onFailure: (r: F) => void = toastError) {
  const [account, setAccount] = useState<BankAccount | null>(null);
  const [pending, start] = useTransition();
  const reveal = () =>
    start(async () => {
      try {
        const r = await load();
        if (r.ok) setAccount(r.account);
        else onFailure(r);
      } catch (e) {
        toast.error(shownMessage(e));
      }
    });
  return { account, pending, reveal, hide: () => setAccount(null) };
}

/** 全桁表示した口座と「隠す」ボタン */
export function RevealedBank({ account, onHide }: { account: BankAccount; onHide: () => void }) {
  return <><BankDetails account={account} /><Button variant="ghost" onClick={onHide}>隠す</Button></>;
}
