import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { Muted } from "@/components/ui/layout";
import { confirmNotifyEmail } from "./actions";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "通知先メールの確認", referrer: "no-referrer" };

/** メールの自動チェックがリンクを開いただけで切り替わらないように、ボタンを押してもらう */
export default async function NotifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return (
    <main className={styles.main}>
      <Card title="通知先メールの確認">
        <Muted>このアドレスで会計局の通知を受け取るには、下のボタンを押してください。</Muted>
        <ActionForm action={confirmNotifyEmail} submitLabel="このアドレスで受け取る" hidden={{ token }} />
      </Card>
    </main>
  );
}
