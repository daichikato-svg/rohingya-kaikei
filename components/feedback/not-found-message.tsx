import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/data";
import styles from "./error-message.module.css";

/** ページや記録が見つからないときの案内 */
export function NotFoundMessage({ home }: { home: { href: string; label: string } }) {
  return (
    <div className={styles.message}>
      <Empty>ページが見つかりません。削除されたか、見る権限がない可能性があります。</Empty>
      <Button asChild variant="outline"><Link href={home.href}>{home.label}</Link></Button>
    </div>
  );
}
