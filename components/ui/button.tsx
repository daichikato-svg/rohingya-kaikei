import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import styles from "./button.module.css";

export type ButtonVariant = "primary" | "outline" | "secondary" | "ghost" | "destructive";

export function Button({
  variant = "primary",
  size = "default",
  block = false,
  asChild = false,
  className,
  ...props
}: ComponentProps<"button"> & { variant?: ButtonVariant; size?: "default" | "sm" | "icon"; block?: boolean; asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(styles.button, styles[variant], styles[`size-${size}`], block && styles.block, className)} {...props} />;
}
