import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data";
import { Muted, Page } from "@/components/ui/layout";
import { requireAdmin } from "@/lib/auth";
import { dateText } from "@/lib/format";
import { getSettings, must } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { purgeImages } from "../actions";

export const metadata: Metadata = { title: "保管期間を過ぎた画像" };

export default async function ImagesPage() {
  await requireAdmin();
  const [settings, result] = await Promise.all([getSettings(), (await createClient()).rpc("list_expired_images")]);
  const rows = must(result);
  return (
    <Page title="保管期間を過ぎた画像" back={{ href: "/treasury/settings", label: "設定" }} narrow>
      <Card title={`対象の画像（${rows.length}枚）`}>
        <Muted>会計年度の終了後{settings.receipt_retention_years}年を過ぎた画像です。削除しても、申請の内容と会計の記録は残ります。一度に表示・削除できるのは500枚までです。</Muted>
        <DataTable rows={rows} rowKey={(r) => r.path} empty="保管期間を過ぎた画像はありません" columns={[{ label: "種類", cell: (r) => r.label }, { label: "利用日・活動日", cell: (r) => dateText(r.base_date) }]} />
        {rows.length > 0 && <ActionForm action={purgeImages} variant="destructive" submitLabel={`${rows.length}枚をまとめて削除する`} confirm={{ title: "画像を削除しますか？", description: "削除した画像は元に戻せません。", label: "削除する" }} />}
      </Card>
    </Page>
  );
}
