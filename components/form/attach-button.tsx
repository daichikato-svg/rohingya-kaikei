"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Muted } from "@/components/ui/layout";
import { shownMessage } from "@/lib/shown-error";
import { MfaRequiredError, uploadFile, type UploadKind } from "@/lib/upload-client";
import { FilePicker } from "./file-picker";
import { MfaDialog } from "./mfa-dialog";

/** 選んだファイルをその場で1つ添付する（送金報告の画像、手動支出の領収書） */
export function AttachButton({ kind, targetId }: { kind: UploadKind; targetId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // 認証コードを求められたファイル。入力が終わったら同じファイルで送り直す
  const [waiting, setWaiting] = useState<File | null>(null);
  const upload = (file: File) =>
    start(async () => {
      try {
        await uploadFile(kind, targetId, file);
        toast.success("添付しました");
        router.refresh();
      } catch (e) {
        if (e instanceof MfaRequiredError) setWaiting(file);
        else toast.error(shownMessage(e));
      }
    });
  return (
    <>
      <FilePicker disabled={pending} onPick={([file]) => upload(file)} />
      {/* 画像の縮小と送信には数秒かかるので、押せない間の理由を見せる */}
      {pending && <div role="status"><Muted>画像を送信しています…</Muted></div>}
      <MfaDialog
        open={waiting !== null}
        onClose={() => setWaiting(null)}
        onVerified={() => {
          const file = waiting;
          setWaiting(null);
          if (file) upload(file);
        }}
      />
    </>
  );
}
