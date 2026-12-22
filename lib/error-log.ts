import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 想定外のエラーを DB（app_errors）に残す（docs/db-design.md「想定外のエラーの記録」）。
 * 残すのは処理名・種類・コード・画面のパス・エラー番号だけ。メッセージ本文・スタックトレース・入力は残さない。
 *
 * - 記録に失敗しても、元の処理は止めない（例外を外に出さない）。
 * - 記録の失敗は console.error にだけ書き、logUnexpected は呼ばない（記録が記録を呼んで繰り返さないように）。
 */
export type AppErrorEntry = { source: string; name: string; code?: string | null; path?: string | null; digest?: string | null };

const SOURCE = /^[A-Za-z0-9_. :/-]{1,100}$/;
const NAME = /^[A-Za-z0-9_.$-]{1,60}$/;
const CODE = /^[\w.-]{1,40}$/;
const DIGEST = /^[\w-]{1,64}$/;
// メールアドレスや、% で符号化した値が残らないよう、@ と % は受け付けない
const PATH = /^\/[\w\-./[\]()~]{0,199}$/;

/** エラーから、記録してよい「種類」と「コード」だけを取り出す。合わない値は捨てる */
export function describeError(e: unknown): { name: string; code: string | null } {
  const rawName = e instanceof Error ? e.name : "unknown";
  const raw = typeof e === "object" && e !== null ? ((e as { code?: unknown }).code ?? (e as { status?: unknown }).status) : undefined;
  const code = (typeof raw === "string" || typeof raw === "number") && CODE.test(String(raw)) ? String(raw) : null;
  return { name: NAME.test(rawName) ? rawName : "unknown", code };
}

/** 画面のパスから、クエリと # 以降を除く。パスの形でなければ残さない */
export function cleanPath(path: string | null | undefined): string | null {
  if (!path) return null;
  const p = path.split(/[?#]/, 1)[0];
  return PATH.test(p) ? p : null;
}

/** DB に1件記録する。失敗しても例外を出さない */
export async function recordAppError(entry: AppErrorEntry): Promise<void> {
  const source = SOURCE.test(entry.source) ? entry.source : "unknown";
  const name = NAME.test(entry.name) ? entry.name : "unknown";
  const code = entry.code && CODE.test(entry.code) ? entry.code : null;
  const digest = entry.digest && DIGEST.test(entry.digest) ? entry.digest : null;
  try {
    const { error } = await createAdminClient().rpc("record_app_error", {
      p_source: source, p_name: name, p_code: code ?? undefined, p_path: cleanPath(entry.path) ?? undefined, p_digest: digest ?? undefined,
    });
    if (error) console.error(`record_app_error failed: ${error.code}`);
  } catch (e) {
    console.error(`record_app_error failed: ${e instanceof Error && NAME.test(e.name) ? e.name : "unknown"}`);
  }
}

/**
 * 応答を返したあとに記録する（応答を遅らせない）。リクエストの外で呼ばれて after が使えないときは、その場で始める
 */
export function scheduleAppError(entry: AppErrorEntry): void {
  try {
    after(() => recordAppError(entry));
  } catch {
    void recordAppError(entry);
  }
}

type RequestErrorContext = { routeType: string; routePath: string };

/**
 * instrumentation.ts の onRequestError から呼ぶ。Server Component・Route Handler・Server Action・proxy で
 * 捕まえられなかったエラーを、ルートの形（/treasury/members/[id] など。ID とクエリは入らない）とエラー番号で残す
 */
export async function recordRequestError(err: unknown, context: RequestErrorContext): Promise<void> {
  const { name, code } = describeError(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : null;
  const routeType = /^[a-z]{1,20}$/.test(context.routeType) ? context.routeType : "unknown";
  await recordAppError({ source: `request.${routeType}`, name, code, path: context.routePath, digest });
}
