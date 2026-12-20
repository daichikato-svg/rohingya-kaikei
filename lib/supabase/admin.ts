import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/env";
import type { Database } from "./database.types";

/**
 * secret key を使うクライアント（RLS を通らない）。
 * 用途は、権限を確認した後のファイル保存・メール送信・Auth の管理だけ。
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("環境変数 SUPABASE_SECRET_KEY が設定されていません");
  return createClient<Database>(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** secret key を使うクライアントの型 */
export type AdminClient = ReturnType<typeof createAdminClient>;
