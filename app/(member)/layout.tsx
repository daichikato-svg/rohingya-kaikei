import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/nav/brand";
import { NavLinks, NotificationBell } from "@/components/nav/nav-links";
import { Shell } from "@/components/nav/shell";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/ui/layout";
import { requireMember } from "@/lib/auth";
import { getUnreadCount } from "@/lib/queries";

export default async function MemberLayout({ children }: { children: ReactNode }) {
  const viewer = await requireMember();
  const unread = await getUnreadCount();
  return (
    <Shell
      side={<><Brand href="/" /><NavLinks menu="member" layout="side" /></>}
      bar={
        <>
          <Brand href="/" />
          <Row>
            {viewer.isTreasurer && <Button asChild variant="secondary" size="sm"><Link href="/treasury" prefetch={false}>会計管理</Link></Button>}
            <NotificationBell unread={unread} />
          </Row>
        </>
      }
      bottom={<NavLinks menu="member" layout="tabs" />}
    >
      {children}
    </Shell>
  );
}
