import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Alert, DataTable } from "@/components/ui/data";
import { Muted, Page } from "@/components/ui/layout";
import { requireAdmin } from "@/lib/auth";
import { dateTimeText } from "@/lib/format";
import { must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { ackAppErrors } from "../actions";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "エラーの記録" };

export default async function AppErrorsPage() {
  await requireAdmin();
  // テーブルは直接読めない。管理者・aal2 だけが DB 関数から読める
  const rows = must(await (await createClient()).rpc("list_app_errors"));
  const unacked = rows.filter((r) => r.new_count > 0);
  return (
    <Page title="エラーの記録" back={{ href: "/treasury/settings", label: "設定" }}>
      <Alert>
        アプリの中で起きた想定外のエラーです。同じ処理・種類・コード・画面のエラーは1行にまとめて数えます。エラーの内容（メッセージ）や入力された値は残していません。会員から「エラー番号」を聞いたときは、下の「エラー番号」の列で探してください。最後に起きてから90日で消えます。確認していないエラーが24時間で10件を超えると、管理者に通知が届きます（1日1回まで）。
      </Alert>
      <Card title={`確認していないエラー（${unacked.length}種類）`}>
        {unacked.length > 0 ? (
          <ActionForm action={ackAppErrors} variant="outline" submitLabel="すべて確認済みにする" confirm={{ title: "すべて確認済みにしますか？", description: "同じエラーがまた起きると、もう一度「確認していない」に戻ります。", label: "確認済みにする" }} />
        ) : (
          <Muted>確認していないエラーはありません。</Muted>
        )}
      </Card>
      <Card>
        <DataTable rows={rows} rowKey={(r) => r.id} empty="記録されたエラーはありません" columns={[
          { label: "最後の発生", cell: (r) => dateTimeText(r.last_seen_at) },
          { label: "件数", numeric: true, cell: (r) => (r.new_count > 0 && r.new_count !== r.count ? `${r.new_count}（累計${r.count}）` : String(r.count)) },
          { label: "処理名", cell: (r) => <code className={styles.code}>{r.source}</code> },
          { label: "種類", cell: (r) => <code className={styles.code}>{r.error_name}</code> },
          { label: "コード", cell: (r) => r.code || "—" },
          { label: "画面", cell: (r) => (r.path ? <code className={styles.code}>{r.path}</code> : "—") },
          { label: "エラー番号", cell: (r) => (r.digests.length ? <span className={styles.digests}>{r.digests.join("\n")}</span> : "—") },
          { label: "最初の発生", cell: (r) => dateTimeText(r.first_seen_at) },
          {
            label: "状態",
            cell: (r) => r.new_count > 0
              ? <ActionForm action={ackAppErrors} hidden={{ id: r.id }} inline size="sm" variant="outline" submitLabel="確認済みにする" />
              : <Badge tone="success">確認済み</Badge>,
          },
        ]} />
        {rows.length === 200 && <Muted>最後に起きた順に200件だけを表示しています。</Muted>}
      </Card>
    </Page>
  );
}
