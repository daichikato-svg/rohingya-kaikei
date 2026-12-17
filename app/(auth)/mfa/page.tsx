import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { TextField } from "@/components/form/inputs";
import { Card } from "@/components/ui/card";
import { Muted } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { verifyTotp } from "./actions";

export const metadata: Metadata = { title: "認証コードの入力" };

export default async function MfaPage() {
  const viewer = await requireMember();
  if (!viewer.hasTotp) redirect("/mypage/mfa");
  return (
    <Card title="認証コードの入力">
      <Muted>会計管理画面を開くには、認証アプリの6桁のコードが必要です。</Muted>
      <ActionForm action={verifyTotp} submitLabel="確認する">
        <TextField name="code" label="認証コード" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
      </ActionForm>
      <Muted><Link href="/">会員画面に戻る</Link></Muted>
    </Card>
  );
}
