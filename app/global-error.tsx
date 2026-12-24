"use client";

import "./globals.css";
import { ErrorMessage } from "@/components/feedback/error-message";
import styles from "./message.module.css";

/** 共通レイアウト自体が表示できないときの画面 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="ja">
      <body>
        <main className={styles.message}>
          <ErrorMessage error={error} retry={retry} title="アプリを表示できませんでした" />
        </main>
      </body>
    </html>
  );
}
