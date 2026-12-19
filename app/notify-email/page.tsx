import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import { Muted } from "@/components/ui/layout";
import { notifyToken } from "@/lib/validation/fields";
import { confirmNotifyEmail } from "./actions";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "通知先メールの確認", referrer: "no-referrer" };

/** メールの自動チェックがリンクを開いただけで切り替わらないように、ボタンを押してもらう */
export default async function NotifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  // 発行した形でないとき（メールアプリでリンクが途中で切れたときなど）は、押しても失敗するボタンを出さない
  const valid = notifyToken.safeParse(token).success;
  return (
    <main className={styles.main}>
      <Card title="通知先メールの確認">
        {valid ? (
          <>
            <Muted>このアドレスで会計局の通知を受け取るには、下のボタンを押してください。</Muted>
            <ActionForm action={confirmNotifyEmail} submitLabel="このアドレスで受け取る" hidden={{ token }} />
          </>
        ) : (
          <Alert tone="warning" title="リンクが正しくありません">メールのリンクを最後まで開けていない可能性があります。メールのリンクをもう一度開くか、マイページから確認メールを送り直してください。</Alert>
        )}
      </Card>
    </main>
  );
}
