import { NotFoundMessage } from "@/components/feedback/not-found-message";
import styles from "./message.module.css";

export default function NotFound() {
  return (
    <main className={styles.message}>
      <NotFoundMessage home={{ href: "/", label: "ホームへ戻る" }} />
    </main>
  );
}
