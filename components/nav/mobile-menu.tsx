"use client";

import { Menu, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { NavLinks } from "./nav-links";
import styles from "./mobile-menu.module.css";

export function MobileMenu({ footer }: { footer: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.root}>
      <Button variant="ghost" size="icon" aria-label={open ? "メニューを閉じる" : "メニューを開く"} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </Button>
      {open && (
        <div className={styles.panel}>
          <NavLinks menu="treasury" layout="side" onNavigate={() => setOpen(false)} />
          <div className={styles.footer} onClick={() => setOpen(false)}>{footer}</div>
        </div>
      )}
    </div>
  );
}
