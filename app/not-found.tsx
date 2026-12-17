import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/data";
import styles from "./message.module.css";

export default function NotFound() {
  return (
    <main className={styles.message}>
      <Empty>ページが見つかりません。削除されたか、見る権限がない可能性があります。</Empty>
      <Button asChild variant="outline"><Link href="/">ホームへ戻る</Link></Button>
    </main>
  );
}
