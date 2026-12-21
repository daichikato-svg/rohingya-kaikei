import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/form/action-form";
import { SelectField, TextField, YenField } from "@/components/form/inputs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data";
import { Checkbox } from "@/components/ui/input";
import { Grid, Muted, Page, Row } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { dateTimeText, todayJst, yenText } from "@/lib/format";
import { categoryKind } from "@/lib/labels";
import { getSettings, must } from "@/lib/queries";
import { getFiscalYear } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import type { Enums } from "@/lib/supabase/database.types";
import { saveCategory, setOpeningBalance, updateSettings } from "./actions";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "設定" };

export default async function SettingsPage() {
  const viewer = await requireTreasurer();
  const supabase = await createClient();
  const fy = await getFiscalYear(todayJst());
  const balances = must(await supabase.from("opening_balances").select("fiscal_year, amount, note, set_at").order("fiscal_year", { ascending: false }));
  const years = [fy.year + 1, fy.year, fy.year - 1, fy.year - 2];
  return (
    <Page title="設定">
      <Card title="期首残高（繰越金）">
        <Muted>前の年度から引き継いだ残高です。収入には含めません。登録していない年度は、前の年度の期末残高を自動で引き継ぎます。</Muted>
        <DataTable rows={balances} rowKey={(b) => String(b.fiscal_year)} empty="期首残高はまだ登録されていません" columns={[
          { label: "年度", cell: (b) => `${b.fiscal_year}年度` }, { label: "金額", numeric: true, cell: (b) => yenText(b.amount) }, { label: "備考", cell: (b) => b.note ?? "—" }, { label: "登録日時", cell: (b) => dateTimeText(b.set_at) },
        ]} />
        <ActionForm action={setOpeningBalance} submitLabel="期首残高を登録する" resetOnSuccess confirm={{ title: "期首残高を登録しますか？", description: "登録済みの年度は上書きします。変更前の金額は操作履歴に残ります。" }}>
          <Grid cols={2}>
            <SelectField name="year" label="年度" required defaultValue={String(fy.year)} options={years.map((y) => ({ value: String(y), label: `${y}年度` }))} />
            <YenField name="amount" label="金額" required />
          </Grid>
          <TextField name="note" label="備考" maxLength={500} />
        </ActionForm>
      </Card>
      <Card title="メール">
        <Muted>5回送っても届かなかったメールを確かめ、会員の通知先を直します。</Muted>
        <Row>
          <Button asChild variant="outline"><Link href="/treasury/settings/mail">送れなかったメールを見る</Link></Button>
        </Row>
      </Card>
      {viewer.isAdmin ? <AdminSettings /> : <Muted>区分・会計年度・自己承認・操作履歴・エラーの記録は、管理者だけが見られます。</Muted>}
    </Page>
  );
}

async function AdminSettings() {
  const supabase = await createClient();
  const [settings, rules, categories] = await Promise.all([
    getSettings(),
    supabase.from("fiscal_year_rules").select("effective_from_year, start_month").order("effective_from_year", { ascending: false }),
    supabase.from("categories").select("*").order("sort_order"),
  ]);
  const latest = must(rules)[0];
  const all = must(categories);
  return (
    <>
      <Card title="承認と会計年度">
        <ActionForm action={updateSettings} submitLabel="保存する" confirm={{ title: "設定を保存しますか？", description: "会計年度の開始月の変更は、次の年度から適用されます。" }}>
          <Checkbox name="allowSelfApproval" label="会計担当者が自分の申請を承認することを認める" defaultChecked={settings.allow_self_approval} />
          <SelectField name="startMonth" label="会計年度の開始月" required defaultValue={String(latest.start_month)} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}月` }))} hint={`${latest.start_month}月始まり（${latest.effective_from_year > 2000 ? `${latest.effective_from_year}年度から適用` : "初期設定"}）。変更した境目の年度は12か月より長く、または短くなります。`} />
        </ActionForm>
      </Card>
      {(Object.keys(categoryKind) as Enums<"category_kind">[]).map((kind) => (
        <Card key={kind} title={categoryKind[kind]}>
          <ul className={styles.categories}>
            {all.filter((c) => c.kind === kind).map((c) => (
              <li key={c.id}>
                <details>
                  <summary>{c.name}{!c.is_active && <Badge>無効</Badge>}</summary>
                  <CategoryForm kind={kind} category={c} />
                </details>
              </li>
            ))}
            <li><details><summary className={styles.add}>＋ 追加する</summary><CategoryForm kind={kind} /></details></li>
          </ul>
        </Card>
      ))}
      <Card title="管理">
        <Row>
          <Button asChild variant="outline"><Link href="/treasury/settings/audit">操作履歴を見る</Link></Button>
          <Button asChild variant="outline"><Link href="/treasury/settings/images">画像の整理</Link></Button>
          <Button asChild variant="outline"><Link href="/treasury/settings/errors">エラーの記録</Link></Button>
        </Row>
      </Card>
    </>
  );
}

function CategoryForm({ kind, category: c }: { kind: string; category?: { id: string; name: string; requires_project: boolean; is_active: boolean } }) {
  return (
    <div className={styles.form}>
      <ActionForm action={saveCategory} hidden={c ? { id: c.id, kind } : { kind, isActive: "true" }} submitLabel={c ? "更新する" : "追加する"} variant={c ? "outline" : "primary"} resetOnSuccess={!c}>
        <TextField name="name" label="名前" required maxLength={50} defaultValue={c?.name} />
        {kind === "expense_type" && <Checkbox name="requiresProject" label="プロジェクト名と内容を必須にする" defaultChecked={c?.requires_project} />}
        {c && <Checkbox name="isActive" label="有効（外すと新しい登録で選べなくなります）" defaultChecked={c.is_active} />}
      </ActionForm>
    </div>
  );
}
