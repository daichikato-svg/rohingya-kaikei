"use server";

import { createHash } from "node:crypto";
import { after } from "next/server";
import type { ActionResult } from "@/lib/action-types";
import { flushOutbox } from "@/lib/mail/outbox";
import { createAdminClient } from "@/lib/supabase/admin";

/** ログインしていない端末でも使える。推測できない1回限りのトークンだけで確認する */
export async function confirmNotifyEmail(form: FormData): Promise<ActionResult> {
  const token = String(form.get("token") ?? "");
  const hash = createHash("sha256").update(token).digest("hex");
  const { data, error } = await createAdminClient().rpc("confirm_notify_email_change", { p_token_hash: hash });
  if (error || !data) return { ok: false, error: "リンクの期限が切れているか、すでに使われています。マイページからやり直してください" };
  after(flushOutbox);
  return { ok: true, message: "通知先を変更しました", redirectTo: "/" };
}
