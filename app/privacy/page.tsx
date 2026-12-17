import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { Page, UserText } from "@/components/ui/layout";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "個人情報の利用目的" };

export default function PrivacyPage() {
  return (
    <main className={styles.main}>
      <Page title="個人情報の利用目的" back={{ href: "/", label: "戻る" }} narrow>
        <Card title="集める情報と目的">
          <UserText>{`ロヒンギャプロジェクトは、会計業務のために次の情報を扱います。

・氏名、メールアドレス、学年、期：会員の確認と連絡
・振込先口座：立替経費の払い戻し
・領収書、証拠写真、送金報告の画像：経費と入金の確認
・操作の記録：不正の防止と会計の確認

会計業務以外の目的には使いません。`}</UserText>
        </Card>
        <Card title="保管と削除">
          <UserText>{`・口座情報は暗号化して保存し、本人と会計担当者だけが見られます。会計担当者が口座番号を表示すると記録が残ります。
・画像は会計年度の終了後3年で削除します。
・退会すると口座情報を削除します。会計の記録（金額・日付・承認者）は残ります。`}</UserText>
        </Card>
        <Card title="問い合わせ">
          <UserText>内容の確認や訂正は、会計担当者に連絡してください。</UserText>
        </Card>
      </Page>
    </main>
  );
}
