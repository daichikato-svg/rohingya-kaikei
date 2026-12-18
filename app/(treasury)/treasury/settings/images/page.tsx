import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data";
import { Muted, Page } from "@/components/ui/layout";
import { requireAdmin } from "@/lib/auth";
import { dateText, dateTimeText } from "@/lib/format";
import { getSettings, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { purgeImages, purgeUnregisteredFiles } from "../actions";

export const metadata: Metadata = { title: "保管期間を過ぎた画像" };

const kindLabel: Record<string, string> = { receipts: "経費の領収書", "payment-proofs": "送金報告の画像", "manual-receipts": "手動支出の領収書" };

export default async function ImagesPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [settings, result, unregisteredResult] = await Promise.all([getSettings(), supabase.rpc("list_expired_images"), supabase.rpc("list_unregistered_files")]);
  const rows = must(result);
  const unregistered = must(unregisteredResult);
  return (
    <Page title="保管期間を過ぎた画像" back={{ href: "/treasury/settings", label: "設定" }} narrow>
      <Card title={`対象の画像（${rows.length}枚）`}>
        <Muted>会計年度の終了後{settings.receipt_retention_years}年を過ぎた画像です。削除しても、申請の内容と会計の記録は残ります。一度に表示・削除できるのは500枚までです。</Muted>
        <DataTable rows={rows} rowKey={(r) => r.path} empty="保管期間を過ぎた画像はありません" columns={[{ label: "種類", cell: (r) => r.label }, { label: "利用日・活動日", cell: (r) => dateText(r.base_date) }]} />
        {rows.length > 0 && <ActionForm action={purgeImages} variant="destructive" submitLabel={`${rows.length}枚をまとめて削除する`} confirm={{ title: "画像を削除しますか？", description: "削除した画像は元に戻せません。", label: "削除する" }} />}
      </Card>
      <Card title={`登録されなかったファイル（${unregistered.length}件）`}>
        <Muted>アップロードの途中で画面を閉じたなどで、どの申請・記録にも登録されなかったファイルです。1日以上たったものを表示します。申請・会計の記録には影響しません。一度に表示・削除できるのは500件までです。</Muted>
        <DataTable rows={unregistered} rowKey={(r) => `${r.bucket}/${r.path}`} empty="登録されなかったファイルはありません" columns={[{ label: "種類", cell: (r) => kindLabel[r.bucket] ?? r.bucket }, { label: "保存した日時", cell: (r) => dateTimeText(r.uploaded_at) }]} />
        {unregistered.length > 0 && <ActionForm action={purgeUnregisteredFiles} variant="destructive" submitLabel={`${unregistered.length}件をまとめて削除する`} confirm={{ title: "ファイルを削除しますか？", description: "削除したファイルは元に戻せません。", label: "削除する" }} />}
      </Card>
    </Page>
  );
}
