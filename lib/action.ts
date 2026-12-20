import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-types";
import { getViewer, isMfaFresh, loginExpired, type Viewer } from "@/lib/auth";
import { logUnexpected } from "@/lib/log";
import { flushOutbox } from "@/lib/mail/outbox";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

/** 利用者にそのまま見せてよいエラー */
export class UserError extends Error {}

type Fns = Database["public"]["Functions"];
type Nullable<T> = { [K in keyof T]: T[K] | null };

/** DB関数を呼ぶ。利用者向けの文（P0001）だけを画面に出し、それ以外はサーバーのログにコードだけ残す */
export async function rpc<N extends keyof Fns>(name: N, args?: Nullable<Fns[N]["Args"]>): Promise<Fns[N]["Returns"]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args as never);
  if (error) throw toUserError(name, error);
  return data as Fns[N]["Returns"];
}

export function toUserError(name: string, error: { code?: string; message: string }) {
  if (error.code === "P0001") return new UserError(error.message);
  // 引数に個人情報が含まれることがあるので、メッセージや詳細は記録しない
  console.error(`rpc ${name} failed: ${error.code}`);
  if (error.code === "42501") return new UserError(FORBIDDEN_MESSAGE);
  return new UserError("処理に失敗しました。入力内容を確認して、もう一度お試しください");
}

/** FormData をオブジェクトにする。name が [] で終わる項目は配列にする */
function toObject(form: FormData) {
  const out: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    if (key.startsWith("$")) continue;
    if (key.endsWith("[]")) out[key.slice(0, -2)] = form.getAll(key);
    else out[key] = form.get(key);
  }
  return out;
}

export type Level = "member" | "treasurer" | "admin";
type Done = { message?: string; redirectTo?: string; id?: string } | void;

/** 本人確認・権限・MFA の確認で使う文言（画面にそのまま出す） */
export const LOGIN_EXPIRED_MESSAGE = "ログインが切れています。ログインし直してください";
export const FORBIDDEN_MESSAGE = "この操作をする権限がありません";
export const NEED_MFA_MESSAGE = "認証コードを入力してください";

/** 確認を通らなかった理由。login：未ログイン・利用停止など、forbidden：権限が足りない、mfa：認証コードの入力が必要 */
export type Denied = "login" | "forbidden" | "mfa";

/**
 * 本人確認 → 権限 → MFA（aal2・30分以内）を、この順番で確認する。通れば会員、通らなければ理由を返す。
 * member は本人確認だけ、treasurer・admin は権限と MFA も確認する。権限と aal2 はDB関数・RLS でも確認している
 */
export async function checkViewer(level: Level): Promise<Viewer | Denied> {
  const viewer = await getViewer();
  if (!viewer || viewer === "blocked") return "login";
  if (level !== "member") {
    if (level === "admin" ? !viewer.isAdmin : !viewer.isTreasurer) return "forbidden";
    if (!viewer.aal2 || !(await isMfaFresh())) return "mfa";
  }
  return viewer;
}

export type AuthFailure =
  | { ok: false; error: string; loginUrl: string }
  | { ok: false; error: string }
  | { ok: false; error: string; needMfa: true };

/** checkViewer の結果を、Server Action がそのまま返せる失敗の形にする。通れば会員を返す */
export async function authorize(level: Level): Promise<Viewer | AuthFailure> {
  const viewer = await checkViewer(level);
  if (viewer === "login") return loginExpired();
  if (viewer === "forbidden") return { ok: false, error: FORBIDDEN_MESSAGE };
  if (viewer === "mfa") return { ok: false, needMfa: true, error: NEED_MFA_MESSAGE };
  return viewer;
}

/** authorize の結果が失敗か */
export function isAuthFailure(result: Viewer | AuthFailure): result is AuthFailure {
  return "ok" in result;
}

/**
 * Server Action の共通処理：本人確認 → 権限 → MFA → 入力検証 → 実行 → 画面の更新 → メール送信。
 * 権限と aal2 はDB関数の中でも確認している。
 */
export function defineAction<S extends z.ZodType>(level: Level, schema: S, run: (input: z.output<S>, viewer: Viewer) => Promise<Done>) {
  return async (form: FormData): Promise<ActionResult> => {
    const viewer = await authorize(level);
    if (isAuthFailure(viewer)) return viewer;
    const parsed = schema.safeParse(toObject(form));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? "")] ??= issue.message;
      return { ok: false, error: "入力内容を確認してください", fields };
    }
    try {
      const done = (await run(parsed.data, viewer)) ?? {};
      revalidatePath("/", "layout");
      after(flushOutbox);
      return { ok: true, ...done };
    } catch (e) {
      if (e instanceof UserError) return { ok: false, error: e.message };
      logUnexpected("action", e);
      return { ok: false, error: "処理に失敗しました。時間をおいてお試しください" };
    }
  };
}

/**
 * サーバーの鍵（service_role）で DB 関数を呼ぶ。エラーの扱いは rpc と同じ（toUserError）。
 * RLS を通らないので、呼ぶ前に必ずサーバー側で権限を確かめ、本人の ID は getViewer から渡すこと。
 * 同じクライアントで Storage も使うときは db に渡す
 */
export async function adminRpc<N extends keyof Fns>(name: N, args?: Nullable<Fns[N]["Args"]>, db: AdminClient = createAdminClient()): Promise<Fns[N]["Returns"]> {
  const { data, error } = await db.rpc(name, args as never);
  if (error) throw toUserError(name, error);
  return data as Fns[N]["Returns"];
}
