import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data";
import { Muted, Page } from "@/components/ui/layout";
import { requireAdmin } from "@/lib/auth";
import { dateText, dateTimeText } from "@/lib/format";
import { getSettings, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { archiveImages, purgeImages, purgeUnregisteredFiles } from "../actions";

export const metadata: Metadata = { title: "画像の整理" };

const kindLabel: Record<string, string> = { receipts: "経費の領収書", "payment-proofs": "送金報告の画像", "manual-receipts": "手動支出の領収書" };

export default async function ImagesPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [settings, result, archivableResult, unregisteredResult] = await Promise.all([
    getSettings(), supabase.rpc("list_expired_images"), supabase.rpc("list_archivable_images"), supabase.rpc("list_unregistered_files"),
  ]);
  const rows = must(result);
  const archivable = must(archivableResult);
  const unregistered = must(unregisteredResult);
  return (
    <Page title="画像の整理" back={{ href: "/treasury/settings", label: "設定" }} narrow>
      <Card title={`対象の画像（${rows.length}枚）`}>
        <Muted>会計年度の終了後{settings.receipt_retention_years}年を過ぎた画像です。削除しても、申請の内容と会計の記録は残ります。一度に表示・削除できるのは500枚までです。</Muted>
        <DataTable rows={rows} rowKey={(r) => r.path} empty="保管期間を過ぎた画像はありません" columns={[{ label: "種類", cell: (r) => r.label }, { label: "利用日・活動日", cell: (r) => dateText(r.base_date) }]} />
        {rows.length > 0 && <ActionForm action={purgeImages} variant="destructive" submitLabel={`${rows.length}枚をまとめて削除する`} confirm={{ title: "画像を削除しますか？", description: "削除した画像は元に戻せません。", label: "削除する" }} />}
      </Card>
      <Card title="古い画像を保存先から外す">
        <Muted>外せる画像 {archivable.length}枚（前年度より前、バックアップ済み）</Muted>
        <Muted>保存先の容量を空けるため、前年度より前の画像（利用日・活動日・支払日で判定。今年度と前年度の画像は残します）を保存先から外し、バックアップ（Backblaze B2、暗号化済み）にだけ残します。バックアップに送ったことを確かめた画像だけが対象です。外した画像はアプリから開けなくなり、「控えに保管中」と表示されます。必要なときは、管理者がバックアップから取り出します。申請の内容と会計の記録は残ります。一度に表示・実行できるのは500枚までです。</Muted>
        <DataTable rows={archivable} rowKey={(r) => r.path} empty="保存先から外せる画像はありません" columns={[{ label: "種類", cell: (r) => r.label }, { label: "利用日・活動日", cell: (r) => dateText(r.base_date) }]} />
        {archivable.length > 0 && <ActionForm action={archiveImages} variant="outline" submitLabel={`${archivable.length}枚を保存先から外す`} confirm={{ title: "画像を保存先から外しますか？", description: "外した画像はアプリから開けなくなります。バックアップからの取り出しは管理者の作業になります。", label: "保存先から外す" }} />}
      </Card>
      <Card title={`登録されなかったファイル（${unregistered.length}件）`}>
        <Muted>アップロードの途中で画面を閉じたなどで、どの申請・記録にも登録されなかったファイルです。1日以上たったものを表示します。申請・会計の記録には影響しません。一度に表示・削除できるのは500件までです。</Muted>
        <DataTable rows={unregistered} rowKey={(r) => `${r.bucket}/${r.path}`} empty="登録されなかったファイルはありません" columns={[{ label: "種類", cell: (r) => kindLabel[r.bucket] ?? r.bucket }, { label: "保存した日時", cell: (r) => dateTimeText(r.uploaded_at) }]} />
        {unregistered.length > 0 && <ActionForm action={purgeUnregisteredFiles} variant="destructive" submitLabel={`${unregistered.length}件をまとめて削除する`} confirm={{ title: "ファイルを削除しますか？", description: "削除したファイルは元に戻せません。", label: "削除する" }} />}
      </Card>
    </Page>
  );
}
