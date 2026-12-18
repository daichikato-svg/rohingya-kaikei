import type { ReactNode } from "react";
import styles from "./shell.module.css";

/** スマホでは上部バー＋本文（＋下部タブ）、PCではサイドバー＋本文 */
export function Shell({ bar, side, bottom, children }: { bar: ReactNode; side: ReactNode; bottom?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <aside className={styles.side}>{side}</aside>
      <div className={styles.column}>
        <header className={styles.bar}>{bar}</header>
        <main className={styles.main}>{children}</main>
      </div>
      {bottom}
    </div>
  );
}
