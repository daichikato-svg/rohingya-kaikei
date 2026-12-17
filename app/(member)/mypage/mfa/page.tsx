import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/form/action-form";
import { TextField } from "@/components/form/inputs";
import { Card } from "@/components/ui/card";
import { Muted, Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { removeTotp } from "../actions";
import { TotpEnroll } from "./totp-enroll";

export const metadata: Metadata = { title: "二段階認証" };

export default async function MfaSettingsPage() {
  const viewer = await requireMember();
  if (!viewer.isTreasurer) redirect("/mypage");
  return (
    <Page title="二段階認証" back={{ href: "/mypage", label: "マイページ" }} narrow>
      {viewer.hasTotp ? (
        <Card title="認証アプリを登録し直す">
          <Muted>機種変更の前に、今の認証アプリのコードを入力して登録を外し、新しい端末で登録し直してください。</Muted>
          <ActionForm action={removeTotp} submitLabel="登録を外す" variant="destructive" confirm={{ title: "認証アプリの登録を外しますか？", description: "登録し直すまで会計管理画面を使えません。" }}>
            <TextField name="code" label="今の認証コード" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
          </ActionForm>
        </Card>
      ) : (
        <Card title="認証アプリを登録する">
          <Muted>会計担当者と管理者は、会計管理画面を使うために認証アプリ（Google Authenticator など）の登録が必要です。</Muted>
          <TotpEnroll />
        </Card>
      )}
    </Page>
  );
}
