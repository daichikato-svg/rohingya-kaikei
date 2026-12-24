import type { Metadata } from "next";
import { NoticeList } from "@/components/notice/notice-list";
import { Page } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { parsePage } from "@/lib/paging";

export const metadata: Metadata = { title: "お知らせ" };

export default async function NoticesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireMember();
  const page = parsePage((await searchParams).page);
  return (
    <Page title="お知らせ">
      <NoticeList page={page} basePath="/notices" />
    </Page>
  );
}
