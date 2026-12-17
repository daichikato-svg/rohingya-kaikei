import Link from "next/link";
import styles from "./brand.module.css";

export function Brand({ sub, href }: { sub?: string; href: string }) {
  return (
    <Link href={href} className={styles.brand}>
      <span className={styles.org}>ロヒンギャプロジェクト</span>
      <span className={styles.name}>会計局{sub && <span className={styles.sub}>{sub}</span>}</span>
    </Link>
  );
}
