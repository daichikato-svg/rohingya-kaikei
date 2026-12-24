import styles from "./skeleton.module.css";

export function PageSkeleton() {
  return (
    <div className={styles.page} role="status" aria-label="読み込み中">
      <div className={styles.title} />
      <div className={styles.block} />
      <div className={styles.block} />
      <div className={styles.block} />
    </div>
  );
}
