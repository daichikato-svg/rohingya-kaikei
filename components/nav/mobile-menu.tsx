"use client";

import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { NavLinks } from "./nav-links";
import styles from "./mobile-menu.module.css";

export function MobileMenu({ footer }: { footer: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  // 戻る操作などで画面が変わったときも閉じる
  const [shownAt, setShownAt] = useState(pathname);
  if (shownAt !== pathname) {
    setShownAt(pathname);
    setOpen(false);
  }
  // Esc キーで閉じ、開くボタンに戻る（キーボードや読み上げで使う人がメニューの中に取り残されないように）
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className={styles.root}>
      <Button ref={toggle} variant="ghost" size="icon" aria-label={open ? "メニューを閉じる" : "メニューを開く"} aria-expanded={open} aria-controls="treasury-mobile-menu" onClick={() => setOpen(!open)}>
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </Button>
      {open && (
        <div id="treasury-mobile-menu" className={styles.panel}>
          <NavLinks menu="treasury" layout="side" onNavigate={() => setOpen(false)} />
          <div className={styles.footer} onClick={() => setOpen(false)}>{footer}</div>
        </div>
      )}
    </div>
  );
}
