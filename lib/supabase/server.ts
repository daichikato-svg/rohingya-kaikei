import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import { authCookieOptions } from "@/lib/mfa-stamp";
import type { Database } from "./database.types";

/** ログイン中の利用者としてアクセスする（RLS が効く）。通常の処理は必ずこちらを使う */
export async function createClient() {
  const store = await cookies();
  return createServerClient<Database>(supabaseUrl(), supabaseKey(), {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Component からは Cookie を書けない。セッションの更新は proxy.ts が行う
        }
      },
    },
  });
}

/** ログイン中の利用者としてアクセスするクライアントの型 */
export type ServerClient = Awaited<ReturnType<typeof createClient>>;
