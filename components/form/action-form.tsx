"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Alert } from "@/components/ui/data";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import type { Action, ActionResult } from "@/lib/action-types";
import { FieldErrors, useFocusFirstError } from "./field";
import { MfaDialog } from "./mfa-dialog";
import styles from "./action-form.module.css";

type Confirm = { title: string; description?: string; label?: string };

/**
 * Server Action を呼ぶフォーム。入力エラー・確認・認証コードの再入力・成功通知・画面の移動をまとめて扱う。
 * エラーのときに入力内容が消えないよう、form の action ではなく onSubmit から呼ぶ。
 */
export function ActionForm({ action, submitLabel, confirm, variant = "primary", size, hidden, children, resetOnSuccess, inline, disabled, onDone }: {
  action: Action;
  submitLabel: string;
  confirm?: Confirm;
  variant?: ButtonVariant;
  size?: "default" | "sm";
  hidden?: Record<string, string>;
  children?: ReactNode;
  resetOnSuccess?: boolean;
  /** ボタンだけのフォーム */
  inline?: boolean;
  disabled?: boolean;
  onDone?: (result: Extract<ActionResult, { ok: true }>) => void;
}) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<FormData | null>(null);
  const [mfa, setMfa] = useState<FormData | null>(null);
  useFocusFirstError(ref, fields);

  function run(form: FormData) {
    start(async () => {
      let result: ActionResult;
      try {
        result = await action(form);
      } catch {
        result = { ok: false, error: "通信に失敗しました。電波の良い場所で、画面を更新して結果を確認してください" };
      }
      if (result.ok) {
        setFields({});
        setError("");
        if (result.message) toast.success(result.message);
        if (resetOnSuccess) ref.current?.reset();
        onDone?.(result);
        if (result.redirectTo) router.push(result.redirectTo);
      } else if (result.needMfa) {
        setMfa(form);
      } else {
        setFields(result.fields ?? {});
        setError(result.error);
        if (inline) toast.error(result.error);
      }
    });
  }

  return (
    <>
      <form
        ref={ref}
        noValidate
        className={inline ? styles.inline : styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          if (confirm) setConfirming(form);
          else run(form);
        }}
      >
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <FieldErrors value={fields}>{children}</FieldErrors>
        {error && !inline && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" variant={variant} size={size} block={!inline} disabled={pending || disabled}>
          {pending ? "処理中…" : submitLabel}
        </Button>
      </form>
      {confirm && (
        <Dialog open={!!confirming} onOpenChange={(o) => !o && setConfirming(null)} title={confirm.title} description={confirm.description}>
          <DialogActions>
            <Button variant="outline" onClick={() => setConfirming(null)}>やめる</Button>
            <Button
              variant={variant === "destructive" ? "destructive" : "primary"}
              onClick={() => {
                const form = confirming!;
                setConfirming(null);
                run(form);
              }}
            >
              {confirm.label ?? submitLabel}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      <MfaDialog
        open={!!mfa}
        onClose={() => setMfa(null)}
        onVerified={() => {
          const form = mfa!;
          setMfa(null);
          run(form);
        }}
      />
    </>
  );
}
