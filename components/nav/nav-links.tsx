"use client";

import { Bell, BookOpen, ChartColumn, House, LayoutDashboard, Megaphone, Receipt, Settings, User, Users, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import styles from "./nav-links.module.css";

type Item = { href: string; label: string; icon: LucideIcon; exact?: boolean };
const menus: Record<"member" | "treasury", Item[]> = {
  member: [
    { href: "/", label: "ホーム", icon: House, exact: true },
    { href: "/notices", label: "お知らせ", icon: Megaphone },
    { href: "/expenses", label: "経費申請", icon: Receipt },
    { href: "/collections", label: "500円徴収", icon: Wallet },
    { href: "/mypage", label: "マイページ", icon: User },
  ],
  treasury: [
    { href: "/treasury", label: "概要", icon: LayoutDashboard, exact: true },
    { href: "/treasury/notices", label: "お知らせ", icon: Megaphone },
    { href: "/treasury/expenses", label: "経費申請", icon: Receipt },
    { href: "/treasury/collections", label: "500円徴収", icon: Wallet },
    { href: "/treasury/members", label: "会員", icon: Users },
    { href: "/treasury/reports", label: "会計報告", icon: ChartColumn },
    { href: "/treasury/ledger", label: "収支", icon: BookOpen },
    { href: "/treasury/settings", label: "設定", icon: Settings },
  ],
};

export function NavLinks({ menu, layout, onNavigate }: { menu: "member" | "treasury"; layout: "side" | "tabs"; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className={styles[layout]} aria-label={menu === "member" ? "メインメニュー" : "会計管理メニュー"}>
      {menus[menu].map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
        return (
          <Link key={href} href={href} onClick={onNavigate} className={cn(styles.link, active && styles.active)} aria-current={active ? "page" : undefined}>
            <Icon aria-hidden />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function NotificationBell({ unread }: { unread: number }) {
  const active = usePathname() === "/notifications";
  return (
    <Link href="/notifications" className={cn(styles.bell, active && styles.bellActive)} aria-current={active ? "page" : undefined}>
      <Bell aria-hidden />
      {/* 読み上げる名前は画面に出さない文で付け、見た目の数字は二重に読ませない。
          aria-label にすると、見える数字が名前に含まれない（音声入力で「7」と言っても押せない）と判定される */}
      <span className={styles.srOnly}>通知（未読{unread}件）</span>
      {unread > 0 && <span className={styles.count} aria-hidden>{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}
