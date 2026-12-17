"use client";

import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import styles from "./message.module.css";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className={styles.message}>
      <Alert tone="danger" title="画面を表示できませんでした">通信状況を確認して、もう一度お試しください。</Alert>
      <Button onClick={reset}>もう一度読み込む</Button>
    </main>
  );
}
