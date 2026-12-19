import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import { getViewer } from "@/lib/auth";
import { inAppBrowser } from "@/lib/in-app-browser";
import { returnPath } from "@/lib/return-path";
import { LoginButton } from "./login-button";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "ログイン" };

const messages: Record<string, { title: string; text: string }> = {
  blocked: { title: "このアカウントは利用できません", text: "利用停止中か、退会済みの可能性があります。会計担当者に連絡してください。" },
  domain: { title: "keio.jp のアカウントが必要です", text: "個人の Gmail などでは登録できません。アカウントを選び直してください。" },
  cancelled: { title: "ログインを中止しました", text: "もう一度ログインするには、下のボタンを押してください。" },
  failed: { title: "ログインできませんでした", text: "もう一度お試しください。続くときは、会計担当者に連絡してください。" },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next: requested } = await searchParams;
  // ログインのあとに戻る画面。サイト内のパスでなければ使わない
  const next = returnPath(requested) ?? undefined;
  const viewer = await getViewer();
  if (viewer && viewer !== "blocked") redirect(next ?? "/");
  const message = error ? (messages[error] ?? messages.failed) : null;
  const inApp = inAppBrowser((await headers()).get("user-agent"));
  return (
    <>
      <Card title="ログイン">
        {next && !message && <Alert tone="info" title="ログインが必要です">ログインのあと、開いていた画面に戻ります。</Alert>}
        {message && <Alert tone={error === "cancelled" ? "info" : "danger"} title={message.title}>{message.text}</Alert>}
        {inApp && (
          <Alert tone="warning" title={`${inApp}の中の画面ではログインできません`}>
            Google の制限により、Safari か Chrome で開く必要があります。{inApp !== "LINE" && "画面のメニューから「ブラウザで開く」を選んでください。"}
          </Alert>
        )}
        {inApp === "LINE" ? <Button asChild block><a href={`/login?openExternalBrowser=1${next ? `&next=${encodeURIComponent(next)}` : ""}`}>Safari・Chrome で開く</a></Button> : <LoginButton next={next} />}
        <ul className={styles.notes}>
          <li>慶應義塾の Google アカウント（<strong>@keio.jp</strong>）だけが使えます。</li>
          <li>はじめての人も同じボタンから入れます。登録の手続きはありません。</li>
        </ul>
      </Card>
      <p className={styles.privacy}><Link href="/privacy">個人情報の利用目的</Link></p>
    </>
  );
}
