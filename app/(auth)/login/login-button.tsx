"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import { startGoogleLogin } from "./actions";
import { GoogleLogo } from "./google-logo";
import styles from "./login-button.module.css";

/** next は、ログインのあとに戻る画面（サーバー側でもう一度確かめる） */
export function LoginButton({ next }: { next?: string }) {
  const [pending, start] = useTransition();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const busy = pending || leaving;
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button
        block
        variant="outline"
        className={styles.google}
        disabled={busy}
        onClick={() =>
          start(async () => {
            setError("");
            try {
              const result = await startGoogleLogin(next);
              if (!result.ok) return setError(result.error);
              setLeaving(true);
              window.location.assign(result.url);
            } catch {
              setError("通信に失敗しました。電波の良い場所でもう一度お試しください");
            }
          })
        }
      >
        <GoogleLogo />
        {busy ? "Google に移動中…" : "Googleでログイン"}
      </Button>
    </>
  );
}
