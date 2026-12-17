"use client";

import { CircleCheck, OctagonX } from "lucide-react";
import { Toaster as Sonner } from "sonner";
import styles from "./toaster.module.css";

export function Toaster() {
  return (
    <Sonner
      position="top-center"
      icons={{ success: <CircleCheck className={styles.success} />, error: <OctagonX className={styles.error} /> }}
      toastOptions={{ className: styles.toast }}
    />
  );
}
