"use client";

import "./globals.css";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import styles from "./message.module.css";

/** 共通レイアウト自体が表示できないときの画面 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="ja">
      <body>
        <main className={styles.message}>
          <Alert tone="danger" title="アプリを表示できませんでした">時間をおいて、もう一度お試しください。続くときは会計担当者に連絡してください。</Alert>
          <Button onClick={reset}>もう一度読み込む</Button>
        </main>
      </body>
    </html>
  );
}
