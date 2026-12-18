import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { DateField, SelectField, TextareaField, TextField, YenField } from "@/components/form/inputs";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { todayJst } from "@/lib/format";
import { getCategories, toOptions } from "@/lib/queries";
import { readSearch, type Search } from "@/lib/search";
import { createEntry } from "../actions";

export const metadata: Metadata = { title: "収入・支出の登録" };

export default async function NewEntryPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const income = (await readSearch(searchParams)).type !== "expense";
  const categories = await getCategories(income ? "income" : "manual_expense");
  return (
    <Page title={income ? "収入を登録する" : "支出を登録する"} back={{ href: "/treasury/ledger", label: "収支" }} narrow>
      <Alert>
        {income
          ? "500円徴収の入金は「500円徴収」の画面で確認すると自動で記録されます。繰越金は「設定」で期首残高として登録してください。"
          : "団体のお金から直接払ったものだけを登録します。会員が立て替えた分は、経費申請で精算してください。領収書は登録後に詳細画面から添付できます。"}
      </Alert>
      <Card>
        <ActionForm
          action={createEntry}
          hidden={{ direction: income ? "income" : "expense", key: randomUUID() }}
          submitLabel="登録する"
          confirm={{ title: "台帳に記録しますか？", description: "記録した取引は削除できません。誤りは取消・訂正で直します。", label: "記録する" }}
        >
          <SelectField name="categoryId" label="区分" required options={toOptions(categories)} />
          <TextField name="title" label="詳細名" required maxLength={100} />
          <DateField name="date" label={income ? "入金日" : "支払日"} required defaultValue={todayJst()} max={todayJst()} />
          <YenField name="amount" label="金額" required />
          <TextareaField name="note" label="備考" maxLength={1000} />
        </ActionForm>
      </Card>
    </Page>
  );
}
