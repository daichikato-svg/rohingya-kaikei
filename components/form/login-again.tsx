"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import styles from "./login-again.module.css";

const NOTE = "ログインのあと、この画面に戻ります。入力中の内容は保存されていないので、もう一度入力してください。";

/** 操作の途中でログインが切れていたときの案内。ログインの画面へ移ると、入力中の内容は消える */
export function LoginAgain({ error, href }: { error: string; href: string }) {
  return (
    <Alert tone="warning" title={error}>
      <p>{NOTE}</p>
      <div className={styles.action}>
        <Button asChild size="sm">
          <a href={href}>ログインの画面へ</a>
        </Button>
      </div>
    </Alert>
  );
}

/** ボタンだけの操作など、案内を置く場所がないときのエラー表示。ログインが切れていたら、ログインの画面へのボタンを付ける */
export function toastError(result: { error: string; loginUrl?: string }) {
  if (!result.loginUrl) return void toast.error(result.error);
  const href = result.loginUrl;
  toast.error(result.error, { description: NOTE, duration: Infinity, action: { label: "ログインの画面へ", onClick: () => window.location.assign(href) } });
}
