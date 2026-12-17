"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startGoogleLogin } from "./actions";

export function LoginButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      block
      disabled={pending}
      onClick={() =>
        start(async () => {
          const url = await startGoogleLogin();
          if (url) window.location.assign(url);
          else toast.error("ログインを開始できませんでした");
        })
      }
    >
      {pending ? "移動中…" : "Googleでログイン"}
    </Button>
  );
}
