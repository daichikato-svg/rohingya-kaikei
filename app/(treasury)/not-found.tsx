import { NotFoundMessage } from "@/components/feedback/not-found-message";

/** 会計管理画面の中で見つからなかったとき。メニューを残す */
export default function TreasuryNotFound() {
  return <NotFoundMessage home={{ href: "/treasury", label: "概要へ戻る" }} />;
}
