"use client";

import { Camera, Paperclip } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { ACCEPT } from "@/lib/upload-client";
import styles from "./file-picker.module.css";

/** 「カメラで撮影」と「写真・ファイルから選ぶ」 */
export function FilePicker({ onPick, multiple, disabled }: { onPick: (files: File[]) => void; multiple?: boolean; disabled?: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) onPick(files);
  };
  return (
    <div className={styles.picker}>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} aria-label="カメラで撮影" />
      <input ref={library} type="file" accept={ACCEPT} multiple={multiple} hidden onChange={pick} aria-label="写真・ファイルから選ぶ" />
      <Button type="button" variant="outline" disabled={disabled} onClick={() => camera.current?.click()}>
        <Camera aria-hidden />カメラで撮影
      </Button>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => library.current?.click()}>
        <Paperclip aria-hidden />写真・ファイル
      </Button>
    </div>
  );
}
