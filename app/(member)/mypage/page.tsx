import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/form/action-form";
import { TextField } from "@/components/form/inputs";
import { SubmitButton } from "@/components/form/submit-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, Details } from "@/components/ui/data";
import { Muted, Page, Row } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { roleLabel } from "@/lib/labels";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { requestNotifyEmail, resetNotifyEmail, signOut, updateProfile } from "./actions";
import { BankReveal } from "./bank-reveal";

export const metadata: Metadata = { title: "マイページ" };

export default async function MyPage() {
  const viewer = await requireMember();
  const supabase = await createClient();
  const [profileResult, bankResult] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", viewer.id).single(),
    supabase.from("bank_accounts").select("account_last4, updated_at").eq("user_id", viewer.id).maybeSingle(),
  ]);
  const p = must(profileResult);
  if (bankResult.error) throw new Error("query failed");
  const bank = bankResult.data;
  return (
    <Page title="マイページ" narrow>
      <Card title="プロフィール">
        <Details items={[["ログイン", p.login_email], ["権限", roleLabel[viewer.role]]]} />
        <ActionForm action={updateProfile} submitLabel="保存する">
          <TextField name="fullName" label="氏名" required maxLength={100} defaultValue={p.full_name} autoComplete="name" />
          <TextField name="grade" label="学年" maxLength={20} defaultValue={p.grade ?? ""} placeholder="例：2年" />
          <TextField name="cohort" label="期" maxLength={20} defaultValue={p.cohort ?? ""} placeholder="例：5期" />
        </ActionForm>
      </Card>
      <Card title="振込先口座" action={bank ? <Badge tone="success">登録済み</Badge> : <Badge tone="danger">未登録</Badge>}>
        {bank ? (
          <>
            <Details items={[["口座番号", `••••${bank.account_last4}`], ["更新日時", dateTimeText(bank.updated_at)]]} />
            <BankReveal />
          </>
        ) : (
          <Alert tone="warning">経費の承認には口座の登録が必要です。</Alert>
        )}
        <Button asChild variant={bank ? "outline" : "primary"}><Link href="/mypage/bank">{bank ? "口座を変更する" : "口座を登録する"}</Link></Button>
      </Card>
      <Card title="通知先メール">
        <Muted>今の通知先：{p.notify_email ?? `${p.login_email}（ログイン用アドレス）`}</Muted>
        <ActionForm action={requestNotifyEmail} submitLabel="確認メールを送る" variant="outline" resetOnSuccess>
          <TextField name="email" label="新しい通知先" required type="email" autoComplete="email" hint="届いたメールのリンクを開くと切り替わります。" />
        </ActionForm>
        {p.notify_email && <ActionForm inline variant="ghost" action={resetNotifyEmail} submitLabel="ログイン用アドレスに戻す" confirm={{ title: "通知先をログイン用アドレスに戻しますか？", label: "戻す" }} />}
      </Card>
      {viewer.isTreasurer && (
        <Card title="二段階認証" action={viewer.hasTotp ? <Badge tone="success">設定済み</Badge> : <Badge tone="danger">未設定</Badge>}>
          <Muted>会計管理画面を使うには、認証アプリの登録が必要です。</Muted>
          <Button asChild variant="outline"><Link href="/mypage/mfa">二段階認証の設定</Link></Button>
        </Card>
      )}
      <Row between>
        <form action={signOut}><SubmitButton variant="outline" pendingLabel="ログアウト中…">ログアウト</SubmitButton></form>
        <Muted><Link href="/privacy">個人情報の利用目的</Link></Muted>
      </Row>
    </Page>
  );
}
