import type { Metadata } from "next";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { NoticeForm } from "../notice-form";

export const metadata: Metadata = { title: "お知らせを投稿する" };

export default async function NewNoticePage() {
  await requireTreasurer();
  return <Page title="お知らせを投稿する" back={{ href: "/treasury/notices", label: "お知らせ" }} narrow><NoticeForm /></Page>;
}
