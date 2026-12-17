import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import { Muted } from "@/components/ui/layout";
import { getViewer } from "@/lib/auth";
import { LoginButton } from "./login-button";

export const metadata: Metadata = { title: "ログイン" };

const messages: Record<string, string> = {
  blocked: "このアカウントは利用できません。利用停止中か退会済みの可能性があります。会計担当者に連絡してください。",
  domain: "keio.jp のアカウントでログインしてください。ほかのアドレスは登録できません。",
  failed: "ログインできませんでした。もう一度お試しください。",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const viewer = await getViewer();
  if (viewer && viewer !== "blocked") redirect("/");
  const { error } = await searchParams;
  return (
    <Card>
      {error && <Alert tone="danger">{messages[error] ?? messages.failed}</Alert>}
      <LoginButton />
      <Muted>慶應義塾の Google アカウント（@keio.jp）だけが使えます。</Muted>
      <Muted><Link href="/privacy">個人情報の利用目的</Link></Muted>
    </Card>
  );
}
