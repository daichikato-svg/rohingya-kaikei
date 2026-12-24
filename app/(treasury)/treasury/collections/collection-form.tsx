import { randomUUID } from "node:crypto";
import { ActionForm } from "@/components/form/action-form";
import { DateField, SelectField, TextareaField, YenField } from "@/components/form/inputs";
import { Card } from "@/components/ui/card";
import { todayJst } from "@/lib/format";
import { getCategories, must, toOptions } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { createCollection, updateCollection } from "./actions";
import { MemberPicker } from "./member-picker";

type Initial = { id: string; purposeId: string; activityDate: string; amount: number; remitTo: string; note: string | null; users: string[] };

export async function CollectionForm({ initial }: { initial?: Initial }) {
  const supabase = await createClient();
  const [purposes, profiles] = await Promise.all([
    getCategories("collection_purpose", initial?.purposeId),
    supabase.from("profiles").select("id, full_name, grade, cohort, status").order("full_name"),
  ]);
  // 利用停止・退会の会員は選べない。すでに対象になっている人は、編集で外れないように残す
  const members = must(profiles)
    .filter((p) => p.status === "active" || initial?.users.includes(p.id))
    .map((p) => ({ id: p.id, name: p.full_name, note: [p.grade, p.cohort, p.status !== "active" && "利用停止・退会"].filter(Boolean).join("・") }));
  return (
    <Card>
      <ActionForm
        action={initial ? updateCollection : createCollection}
        hidden={initial ? { id: initial.id } : { key: randomUUID() }}
        submitLabel={initial ? "更新する" : "作成して通知する"}
        confirm={{ title: initial ? "徴収依頼を更新しますか？" : "徴収依頼を作成しますか？", description: initial ? "新しく加えた会員には通知が届きます。" : "対象の会員にメールとサイト内通知が届きます。" }}
      >
        <DateField name="activityDate" label="徴収日（活動日）" required defaultValue={initial?.activityDate ?? todayJst()} />
        <SelectField name="purposeId" label="徴収目的" required defaultValue={initial?.purposeId} options={toOptions(purposes)} />
        <YenField name="amount" label="1人あたりの金額" required defaultValue={initial?.amount ?? 500} />
        <TextareaField name="remitTo" label="送金先" required maxLength={500} defaultValue={initial?.remitTo} hint="サークルの口座、PayPayのID、現金の渡し方など。対象の会員に表示されます。" />
        <TextareaField name="note" label="備考" maxLength={1000} defaultValue={initial?.note ?? ""} />
        <MemberPicker members={members} initial={initial?.users ?? []} />
      </ActionForm>
    </Card>
  );
}
