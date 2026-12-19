import { NotFoundMessage } from "@/components/feedback/not-found-message";

/** 会員画面の中で見つからなかったとき。メニューを残す */
export default function MemberNotFound() {
  return <NotFoundMessage home={{ href: "/", label: "ホームへ戻る" }} />;
}
