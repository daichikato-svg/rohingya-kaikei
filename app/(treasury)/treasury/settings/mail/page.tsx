import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Alert, DataTable } from "@/components/ui/data";
import { Muted, Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "送れなかったメール" };

export default async function FailedMailPage() {
  await requireTreasurer();
  // 宛先は返さない（エラー文の中のアドレスも DB で伏せる）。会計担当者・aal2 だけが読める
  const rows = must(await (await createClient()).rpc("list_failed_emails"));
  return (
    <Page title="送れなかったメール" back={{ href: "/treasury/settings", label: "設定" }}>
      <Alert>5回送っても届かなかったメールです。アドレスの誤りが多いので、会員名を押して、その会員の画面で通知先を直してください（一般会員は会計担当者が、会計担当者と管理者は管理者が直せます）。記録は90日で消えます。</Alert>
      <Card>
        <DataTable rows={rows} rowKey={(r) => r.id} empty="送れなかったメールはありません" columns={[
          { label: "日時", cell: (r) => dateTimeText(r.created_at) },
          {
            label: "会員",
            // 宛先の会員が分かる行は、通知先を直せる会員の画面へ移れるようにする
            cell: (r) => (r.user_id ? <Link href={`/treasury/members/${r.user_id}`}>{r.member_name ?? "会員"}</Link> : (r.member_name ?? "—")),
          },
          { label: "件名", cell: (r) => r.title ?? "—" },
          { label: "エラー", cell: (r) => <span className={styles.error}>{r.last_error || "—"}</span> },
        ]} />
        {rows.length === 100 && <Muted>新しい100件だけを表示しています。</Muted>}
      </Card>
    </Page>
  );
}
