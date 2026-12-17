import type { ReactNode } from "react";
import styles from "./layout.module.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className={styles.main}>
      <div className={styles.panel}>
        <div className={styles.brand}>
          <p className={styles.org}>ロヒンギャプロジェクト</p>
          <p className={styles.name}>会計局</p>
        </div>
        {children}
      </div>
    </main>
  );
}
