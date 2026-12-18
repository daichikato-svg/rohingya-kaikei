import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/nav/brand";
import { MobileMenu } from "@/components/nav/mobile-menu";
import { NavLinks, NotificationBell } from "@/components/nav/nav-links";
import { Shell } from "@/components/nav/shell";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { getUnreadCount } from "@/lib/queries";

// 全会員へのメール送信が終わるまで待てるようにする（操作の応答を返した後に送る）
export const maxDuration = 60;

export default async function TreasuryLayout({ children }: { children: ReactNode }) {
  await requireTreasurer();
  const unread = await getUnreadCount();
  const toMember = <Button asChild variant="outline" size="sm"><Link href="/">会員画面へ</Link></Button>;
  return (
    <Shell
      side={<><Brand href="/treasury" sub="会計管理" /><NavLinks menu="treasury" layout="side" />{toMember}</>}
      bar={<><Brand href="/treasury" sub="会計管理" /><Row><NotificationBell unread={unread} /><MobileMenu footer={toMember} /></Row></>}
    >
      {children}
    </Shell>
  );
}
