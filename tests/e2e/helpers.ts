import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { loadEnvFile } from "node:process";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";

loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("E2E はローカルの Supabase に対してだけ実行できます");

/** Google ログインの代わりに、seed の会員のセッションを Cookie に入れる */
export async function openAs(browser: Browser, who: "member1" | "member2" | "treasurer" | "admin", options?: BrowserContextOptions): Promise<Page> {
  const jar: { name: string; value: string }[] = [];
  const supabase = createServerClient(url, apikey, { cookies: { getAll: () => [], setAll: (l) => void jar.push(...l) } });
  const { error } = await supabase.auth.signInWithPassword({ email: `test-${who}@keio.jp`, password: "local-test-only" });
  if (error) throw error;
  const context = await browser.newContext(options);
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

/** DB を seed の状態に戻し、API が応答するまで待つ */
export async function resetDb() {
  execFileSync("npx", ["supabase", "db", "reset"], { stdio: "pipe" });
  for (let i = 0; i < 60; i++) {
    const ok = await Promise.all([fetch(`${url}/auth/v1/health`, { headers: { apikey } }), fetch(`${url}/rest/v1/categories?select=id`, { headers: { apikey } })])
      .then(([auth, rest]) => auth.ok && rest.status === 401, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Supabase が起動しません");
}

export const anonClient = () => createClient(url, apikey, { auth: { persistSession: false } });

/** 画面を通さず、そのページの会員として API を直接呼ぶ */
export async function apiAs(page: Page) {
  const jar = await page.context().cookies();
  return createServerClient(url, apikey, { cookies: { getAll: () => jar, setAll: () => {} } });
}

type Mail = { ID: string; Subject: string; To: { Address: string }[] };
const mailpit = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:54324/api/v1${path}`, init);
export const clearMails = () => mailpit("/messages", { method: "DELETE" });
export const listMails = async () => ((await (await mailpit("/messages?limit=200")).json()) as { messages: Mail[] }).messages;
export const mailText = async (id: string) => ((await (await mailpit(`/message/${id}`)).json()) as { Text: string }).Text;

// 日付に依存する確認は、実行した日の日本時間から期待値を作る（固定の年月を書くと、月や年度が変わった日から失敗するため）
export const todayJst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const thisMonth = () => todayJst().slice(0, 7);
/** 日本時間で今日から n 日前 */
export const daysAgo = (n: number) => new Date(Date.now() + 9 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);
/** 開始月が4月のときの、今日が属する会計年度 */
export const thisFiscalYear = () => {
  const [y, m] = todayJst().split("-").map(Number);
  return m >= 4 ? y : y - 1;
};
