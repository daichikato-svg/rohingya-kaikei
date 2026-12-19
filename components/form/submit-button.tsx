"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

/** form の action に Server Action を直接渡すフォームの送信ボタン。送信中は押せなくし、処理中であることを見せる */
export function SubmitButton({ children, pendingLabel, ...props }: Omit<ComponentProps<typeof Button>, "type"> & { pendingLabel: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} {...props}>{pending ? pendingLabel : children}</Button>;
}
