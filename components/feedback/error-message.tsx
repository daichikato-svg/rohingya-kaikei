"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import styles from "./error-message.module.css";

/**
 * 画面を表示できなかったときの案内。retry はサーバーから読み込み直す（reset は読み込み直さないので使わない）。
 * サーバーのエラーには番号（digest）が付くので、問い合わせのときにサーバーの記録と突き合わせられるよう表示する
 */
export function ErrorMessage({ error, retry, home, title = "画面を表示できませんでした" }: {
  error: unknown;
  retry: () => void;
  home?: { href: string; label: string };
  title?: string;
}) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <div className={styles.message}>
      <Alert tone="danger" title={title}>
        通信状況を確認して、もう一度お試しください。続くときは会計担当者に連絡してください。
      </Alert>
      <Button onClick={retry}>もう一度読み込む</Button>
      {home && <Button asChild variant="outline"><Link href={home.href}>{home.label}</Link></Button>}
      {digest && <p className={styles.digest}>エラー番号：{digest}</p>}
    </div>
  );
}
