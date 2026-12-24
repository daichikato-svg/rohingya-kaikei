"use server";

import { createHash } from "node:crypto";
import { after } from "next/server";
import type { ActionResult } from "@/lib/action-types";
import { flushOutbox } from "@/lib/mail/outbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyToken } from "@/lib/validation/fields";

/** ログインしていない端末でも使える。推測できない1回限りのトークンだけで確認する */
export async function confirmNotifyEmail(form: FormData): Promise<ActionResult> {
  const failed = { ok: false, error: "リンクの期限が切れているか、すでに使われています。マイページからやり直してください" } as const;
  // 発行した形でないトークンは、DB に問い合わせずに断る
  const token = notifyToken.safeParse(form.get("token"));
  if (!token.success) return failed;
  const hash = createHash("sha256").update(token.data).digest("hex");
  const { data, error } = await createAdminClient().rpc("confirm_notify_email_change", { p_token_hash: hash });
  if (error || !data) return failed;
  after(flushOutbox);
  return { ok: true, message: "通知先を変更しました", redirectTo: "/" };
}
