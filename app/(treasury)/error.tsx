"use client";

import { ErrorMessage } from "@/components/feedback/error-message";

/** 会計管理画面の中のエラー。メニューを残したまま、本文の場所に案内を出す */
export default function TreasuryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorMessage error={error} retry={retry} home={{ href: "/treasury", label: "概要へ戻る" }} />;
}
