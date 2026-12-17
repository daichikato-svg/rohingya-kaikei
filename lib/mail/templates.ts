import { appBaseUrl } from "@/lib/env";

/** 本文は結果とリンクだけ。口座番号・金額の内訳・画像は載せない */
export function renderMail(p: { name: string; title: string; body: string; link: string }) {
  return {
    subject: `【会計局】${p.title}`,
    text: `${p.name} さん\n\n${p.body}\n\n▼ アプリで確認する\n${appBaseUrl()}${p.link}\n\n--\nロヒンギャプロジェクト会計局\nこのメールは自動で送信しています。`,
  };
}
