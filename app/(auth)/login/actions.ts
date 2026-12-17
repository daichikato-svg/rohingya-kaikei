"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export async function startGoogleLogin(): Promise<string | null> {
  // Server Action の Origin は Next.js が Host と一致することを確認済み。戻り先は Supabase の許可リストでも制限される
  const origin = (await headers()).get("origin");
  if (!origin) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback`, skipBrowserRedirect: true, queryParams: { hd: "keio.jp", prompt: "select_account" } },
  });
  return error ? null : data.url;
}
