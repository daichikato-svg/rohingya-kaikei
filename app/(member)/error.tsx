"use client";

import { ErrorMessage } from "@/components/feedback/error-message";

/** 会員画面の中のエラー。メニューを残したまま、本文の場所に案内を出す */
export default function MemberError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorMessage error={error} retry={retry} home={{ href: "/", label: "ホームへ戻る" }} />;
}
