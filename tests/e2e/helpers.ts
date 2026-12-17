import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { loadEnvFile } from "node:process";
import { createServerClient } from "@supabase/ssr";
import type { Browser, Page } from "@playwright/test";

loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("E2E はローカルの Supabase に対してだけ実行できます");

/** Google ログインの代わりに、seed の会員のセッションを Cookie に入れる */
export async function openAs(browser: Browser, who: "member1" | "member2" | "treasurer" | "admin"): Promise<Page> {
  const jar: { name: string; value: string }[] = [];
  const supabase = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { cookies: { getAll: () => [], setAll: (l) => void jar.push(...l) } });
  const { error } = await supabase.auth.signInWithPassword({ email: `test-${who}@keio.jp`, password: "local-test-only" });
  if (error) throw error;
  const context = await browser.newContext();
  await context.addCookies(jar.map(({ name, value }) => ({ name, value, domain: "localhost", path: "/" })));
  return context.newPage();
}

export function totp(secret: string, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** 認証アプリを登録して会計管理画面に入る。シークレットを返す */
export async function enrollMfa(page: Page) {
  await page.goto("/treasury");
  await page.waitForURL("**/mypage/mfa");
  await page.getByRole("button", { name: "登録を始める" }).click();
  const secret = (await page.locator("code").textContent())!;
  await page.getByLabel("認証アプリに表示された6桁のコード").fill(totp(secret));
  await page.getByRole("button", { name: "登録する" }).click();
  await page.waitForURL("**/treasury");
  return secret;
}

export async function expectNoHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 0) throw new Error(`${page.url()} で横スクロールが出ています（${over}px）`);
}

/** 画面では作れない状態（何年も前のデータなど）を、ローカルのDBに直接用意する */
export const sql = (query: string) =>
  execFileSync("docker", ["exec", "-i", "supabase_db_rohingya-kaikei", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"], { input: query, encoding: "utf8" }).trim();
