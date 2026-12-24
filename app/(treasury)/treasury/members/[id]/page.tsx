import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BankCard } from "@/components/bank/bank-card";
import { ActionForm } from "@/components/form/action-form";
import { SelectField, TextField } from "@/components/form/inputs";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Alert, Details } from "@/components/ui/data";
import { Muted, Page, Split } from "@/components/ui/layout";
import { countActiveAdmins, isAdminShortage, isLastAdmin } from "@/lib/admins";
import { requireTreasurer } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { memberStatus, roleLabel } from "@/lib/labels";
import { logUnexpected } from "@/lib/log";
import { isUuid } from "@/lib/paging";
import { maybe } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { changeLoginEmail, resetMemberMfa, setMemberRole, setMemberStatus, setNotifyEmail } from "../actions";

export const metadata: Metadata = { title: "会員の詳細" };

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireTreasurer();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const [found, admins] = await Promise.all([
    supabase.from("profiles").select("*, user_roles!user_roles_user_id_fkey(role), bank_accounts(account_last4)").eq("id", id).maybeSingle(),
    countActiveAdmins(),
  ]);
  const p = maybe(found);
  if (!p) notFound();
  const role = p.user_roles?.role ?? "member";
  // 最後の管理者は、権限を下げることも、停止・退会させることもできない（DB 関数でも止める）
  const lastAdmin = isLastAdmin({ role, status: p.status }, admins);
  const canChangeStatus = p.status !== "withdrawn" && (role === "member" || viewer.isAdmin) && !lastAdmin;
  // 管理者が足りないときは、利用中の会員を1回の操作で管理者にできるようにする
  const suggestAdmin = viewer.isAdmin && p.status === "active" && role !== "admin" && isAdminShortage(admins);
  // 会計担当者が直せるのは一般会員の通知先だけ（DB でも確かめる）
  const canChangeNotify = p.status !== "withdrawn" && (role === "member" || viewer.isAdmin);
  // 管理者は、ほかの会員の認証アプリの登録を解除できる（スマホをなくしたとき）
  // 確かめられなかったとき（null）は、解除の欄を黙って隠さずに案内を出す
  const totpCount = viewer.isAdmin && id !== viewer.id && p.status !== "withdrawn" ? await countTotp(id) : 0;
  return (
    <Page title={p.full_name} back={{ href: "/treasury/members", label: "会員" }} action={<StatusBadge status={memberStatus[p.status]} />}>
      <Split
        main={
          <>
            <Card title="会員情報">
              <Details items={[["ログイン", p.login_email], ["通知先", p.notify_email ?? "ログイン用アドレスと同じ"], ["学年", p.grade ?? "—"], ["期", p.cohort ?? "—"], ["権限", roleLabel[role]], ["登録日時", dateTimeText(p.created_at)]]} />
            </Card>
            {p.status !== "withdrawn" && <BankCard userId={id} last4={p.bank_accounts?.account_last4 ?? null} />}
            {p.status !== "withdrawn" && !canChangeNotify && (
              <Card title="通知先メールを直す">
                <Muted>会計担当者と管理者の通知先を直せるのは管理者だけです。</Muted>
              </Card>
            )}
            {canChangeNotify && (
              <Card title="通知先メールを直す">
                <Muted>通知が届かない会員の通知先を直します。元のアドレスにも変更を知らせます。</Muted>
                <ActionForm action={setNotifyEmail} hidden={{ id }} variant="outline" submitLabel="通知先を変更する" resetOnSuccess confirm={{ title: "通知先を変更しますか？", description: "入力したアドレスに間違いがないか確認してください。" }}>
                  <TextField name="email" label="新しい通知先" required type="email" autoComplete="off" />
                </ActionForm>
              </Card>
            )}
          </>
        }
        side={
          <>
            {viewer.isAdmin && p.status === "active" && (
              <Card title="権限">
                <Muted>管理者は、会計担当者の機能に加えて、権限の変更や認証アプリの登録の解除ができます。何人でも指定でき、2人以上を勧めます。</Muted>
                {suggestAdmin && (
                  <>
                    <Alert tone="warning">管理者が足りません。認証アプリをなくしたときに復旧できるよう、2人以上にしてください。</Alert>
                    <ActionForm action={setMemberRole} hidden={{ id, role: "admin" }} submitLabel="管理者に指定する" confirm={{ title: `${p.full_name}さんを管理者に指定しますか？`, description: "会計担当者の機能に加えて、権限の変更や認証アプリの登録の解除ができるようになります。本人は次に会計管理画面を開いたときに認証アプリを登録します。本人と管理者に通知します。" }} />
                  </>
                )}
                {lastAdmin ? (
                  <Muted>最後の管理者なので、権限を変えられません。先に別の会員を管理者に指定してください。</Muted>
                ) : (
                  <ActionForm key={role} action={setMemberRole} hidden={{ id }} variant={suggestAdmin ? "outline" : "primary"} submitLabel="権限を変更する" confirm={{ title: `${p.full_name}さんの権限を変更しますか？`, description: "本人と管理者に通知します。" }}>
                    <SelectField name="role" label="権限" required defaultValue={role} options={Object.entries(roleLabel).map(([value, label]) => ({ value, label }))} />
                  </ActionForm>
                )}
              </Card>
            )}
            <Card title="利用状態">
              {p.status === "withdrawn" && <Muted>退会済みです。会計の記録だけが残っています。</Muted>}
              {/* 会計担当者には、まず「管理者だけが変えられる」ことを伝える */}
              {lastAdmin && viewer.isAdmin && <Muted>最後の管理者なので、利用停止・退会はできません。先に別の会員を管理者に指定してください。</Muted>}
              {!canChangeStatus && !(lastAdmin && viewer.isAdmin) && p.status !== "withdrawn" && <Muted>会計担当者と管理者の状態を変えられるのは管理者だけです。</Muted>}
              {canChangeStatus && (p.status === "active" ? (
                <ActionForm action={setMemberStatus} hidden={{ id, status: "suspended" }} variant="outline" submitLabel="利用を停止する" confirm={{ title: `${p.full_name}さんの利用を停止しますか？`, description: "ログインできなくなります。データは残り、いつでも再開できます。本人にメールで知らせます。" }} />
              ) : (
                <ActionForm action={setMemberStatus} hidden={{ id, status: "active" }} submitLabel="利用を再開する" confirm={{ title: `${p.full_name}さんの利用を再開しますか？` }} />
              ))}
              {canChangeStatus && (
                <ActionForm action={setMemberStatus} hidden={{ id, status: "withdrawn" }} variant="destructive" submitLabel="退会処理をする" confirm={{ title: `${p.full_name}さんを退会にしますか？`, description: "ログインできなくなり、口座情報を削除します。元に戻せません。会計の記録は残ります。" }} />
              )}
            </Card>
            {totpCount === null && (
              <Card title="認証アプリの登録を解除する">
                <Muted>認証アプリの登録状況を確認できませんでした。時間をおいて画面を開き直してください。</Muted>
              </Card>
            )}
            {totpCount !== null && totpCount > 0 && (
              <Card title="認証アプリの登録を解除する">
                <Muted>認証アプリを入れたスマホをなくした会員のために使います。本人確認をしてから解除してください。解除すると、次に会計管理画面を開いたときに登録し直します。本人にメールで知らせ、操作履歴に残ります。</Muted>
                <ActionForm action={resetMemberMfa} hidden={{ id }} variant="destructive" submitLabel="登録を解除する" confirm={{ title: `${p.full_name}さんの認証アプリの登録を解除しますか？`, description: "本人確認が済んでいることを確かめてください。" }} />
              </Card>
            )}
            {viewer.isAdmin && p.status !== "withdrawn" && (
              <Card title="ログイン用アドレスの変更">
                <Alert tone="warning">慶應IDが変わったときだけ使います。新しいアドレスで先にログインすると別の会員として登録されるため、変更してからログインしてもらってください。</Alert>
                <ActionForm action={changeLoginEmail} hidden={{ id }} variant="outline" submitLabel="アドレスを変更する" resetOnSuccess confirm={{ title: "ログイン用アドレスを変更しますか？", description: "今のアドレスではログインできなくなります。" }}>
                  <TextField name="email" label="新しいアドレス（@keio.jp）" required type="email" autoComplete="off" />
                </ActionForm>
              </Card>
            )}
          </>
        }
      />
    </Page>
  );
}

async function countTotp(userId: string): Promise<number | null> {
  const { data, error } = await createAdminClient().auth.admin.mfa.listFactors({ userId });
  if (error) {
    logUnexpected("listFactors", error);
    return null;
  }
  return data.factors.filter((f) => f.status === "verified").length;
}
