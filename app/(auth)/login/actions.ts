"use server";

import { headers } from "next/headers";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import { logUnexpected } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";

/** 未設定のまま進むと英語のエラー画面に移ってしまうので、先に確かめる */
async function isGoogleEnabled() {
  const res = await fetch(`${supabaseUrl()}/auth/v1/settings`, { headers: { apikey: supabaseKey() }, cache: "no-store" });
  return res.ok && ((await res.json()) as { external?: { google?: boolean } }).external?.google === true;
}

export async function startGoogleLogin(): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const failed = { ok: false, error: "ログインを開始できませんでした。時間をおいてお試しください" } as const;
  // Server Action の Origin は Next.js が Host と一致することを確認済み。戻り先は Supabase の許可リストでも制限される
  const origin = (await headers()).get("origin");
  if (!origin) return failed;
  const enabled = await isGoogleEnabled().catch((e) => {
    logUnexpected("isGoogleEnabled", e);
    return false;
  });
  if (!enabled) return { ok: false, error: "Google ログインがまだ設定されていません（docs/setup.md の「Supabase」を参照）" };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback`, skipBrowserRedirect: true, queryParams: { hd: "keio.jp", prompt: "select_account" } },
  });
  if (error || !data.url) {
    logUnexpected("signInWithOAuth", error);
    return failed;
  }
  return { ok: true, url: data.url };
}
