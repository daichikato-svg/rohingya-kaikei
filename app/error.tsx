"use client";

import { ErrorMessage } from "@/components/feedback/error-message";
import styles from "./message.module.css";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className={styles.message}>
      {/* 画面全体が置き換わってメニューが消えるので、ホームへ戻る道を残す */}
      <ErrorMessage error={error} retry={retry} home={{ href: "/", label: "ホームへ戻る" }} />
    </main>
  );
}
