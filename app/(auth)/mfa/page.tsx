import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { OtpField } from "@/components/form/otp-field";
import { Card } from "@/components/ui/card";
import { Muted } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { treasuryReturnPath } from "@/lib/treasury-path";
import { verifyTotp } from "./actions";

export const metadata: Metadata = { title: "認証コードの入力" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const viewer = await requireMember();
  if (!viewer.hasTotp) redirect("/mypage/mfa");
  const next = treasuryReturnPath((await searchParams).next);
  return (
    <Card title="認証コードの入力">
      <Muted>会計管理画面を開くには、認証アプリの6桁のコードが必要です。</Muted>
      <ActionForm action={verifyTotp} hidden={next ? { next } : undefined} submitLabel="確認する">
        <OtpField autoFocus />
      </ActionForm>
      <Muted>スマホを替えたなどでコードが分からないときは、管理者に登録の解除を頼んでください。</Muted>
      <Muted><Link href="/">会員画面に戻る</Link></Muted>
    </Card>
  );
}
