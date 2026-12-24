import type { Metadata } from "next";
import Link from "next/link";
import { NoticeList } from "@/components/notice/notice-list";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { parsePage } from "@/lib/paging";
import { readSearch, type Search } from "@/lib/search";

export const metadata: Metadata = { title: "お知らせの管理" };

export default async function TreasuryNoticesPage({ searchParams }: { searchParams: Search }) {
  await requireTreasurer();
  const page = parsePage((await readSearch(searchParams)).page);
  return (
    <Page title="お知らせ" action={<Button asChild><Link href="/treasury/notices/new">投稿する</Link></Button>}>
      <NoticeList page={page} basePath="/treasury/notices" />
    </Page>
  );
}
