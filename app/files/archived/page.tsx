import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/data";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "控えに保管中の画像" };

/**
 * 保存先から外した画像（#100）を開いたときの案内。/files/[kind]/[id] が、行を読める人だけをここへ移す。
 * どの画像かは受け取らず、個人の情報も出さない
 */
export default function ArchivedFilePage() {
  return (
    <main className={styles.main}>
      <Card title="控えに保管中の画像">
        <Alert title="この画像はアプリから開けません">
          この画像は保存先から外し、バックアップに保管しています。必要なときは管理者に依頼してください。申請の内容と会計の記録は、そのまま確認できます。
        </Alert>
      </Card>
      <Button asChild variant="outline"><Link href="/">ホームへ戻る</Link></Button>
    </main>
  );
}
