import type { Metadata } from "next";
import { ActionForm } from "@/components/form/action-form";
import { SelectField, TextField } from "@/components/form/inputs";
import { Card } from "@/components/ui/card";
import { Muted, Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { getMyBankAccountForEdit } from "@/lib/crypto/bank";
import { ACCOUNT_TYPES } from "@/lib/validation/bank";
import { saveBankAccount } from "../actions";

export const metadata: Metadata = { title: "振込先口座" };

export default async function BankPage() {
  const viewer = await requireMember();
  // 変更のときは、口座番号以外の今の内容を入れておく。口座番号は画面に出さず、入力し直してもらう
  const current = await getMyBankAccountForEdit(viewer.id);
  return (
    <Page title="振込先口座" back={{ href: "/mypage", label: "マイページ" }} narrow>
      <Card>
        <Muted>経費の払い戻しに使います。暗号化して保存し、あなたと会計担当者だけが見られます。</Muted>
        <ActionForm action={saveBankAccount} submitLabel="保存する">
          <TextField name="bankName" label="金融機関名" required maxLength={50} placeholder="例：三菱UFJ銀行" autoComplete="off" defaultValue={current?.bankName} />
          <TextField name="branchName" label="支店名" required maxLength={50} placeholder="例：三田支店" autoComplete="off" defaultValue={current?.branchName} />
          <SelectField name="accountType" label="預金種別" required options={ACCOUNT_TYPES.map((v) => ({ value: v, label: v }))} defaultValue={current?.accountType} />
          <TextField name="accountNumber" label="口座番号" required inputMode="numeric" maxLength={8} autoComplete="off"
            hint={`${current ? `登録済みの口座番号（末尾 ${current.last4}）も、もう一度入力してください。` : ""}7桁で入力してください。ゆうちょ銀行は、振込用の店名と口座番号（7桁）か、記号番号の番号（8桁）を入力してください。`} />
          <TextField name="accountHolder" label="口座名義（カタカナ）" required maxLength={60} placeholder="例：ケイオウ ハナコ" autoComplete="off" defaultValue={current?.accountHolder} />
        </ActionForm>
      </Card>
    </Page>
  );
}
