"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { uploadFile, type UploadKind } from "@/lib/upload-client";
import { FilePicker } from "./file-picker";

/** 選んだファイルをその場で1つ添付する（送金報告の画像、手動支出の領収書） */
export function AttachButton({ kind, targetId }: { kind: UploadKind; targetId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <FilePicker
      disabled={pending}
      onPick={([file]) =>
        start(async () => {
          try {
            await uploadFile(kind, targetId, file);
            toast.success("添付しました");
            router.refresh();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "アップロードに失敗しました");
          }
        })
      }
    />
  );
}
