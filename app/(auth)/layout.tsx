import { HandCoins, ReceiptJapaneseYen, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./layout.module.css";

const features = [
  { icon: ReceiptJapaneseYen, text: "立て替えた経費を申請し、振込までの状況を確認" },
  { icon: HandCoins, text: "活動費の徴収と送金報告" },
  { icon: ShieldCheck, text: "口座情報は暗号化し、本人と会計担当者だけが閲覧" },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className={styles.main}>
      <section className={styles.hero}>
        <span className={styles.mark}><ReceiptJapaneseYen aria-hidden /></span>
        <div>
          <p className={styles.org}>ロヒンギャプロジェクト</p>
          <h1 className={styles.name}>会計局</h1>
        </div>
        <ul className={styles.features}>
          {features.map(({ icon: Icon, text }) => <li key={text}><Icon aria-hidden />{text}</li>)}
        </ul>
      </section>
      <section className={styles.content}>
        <div className={styles.panel}>{children}</div>
      </section>
    </main>
  );
}
