// 手元で画面を見るためのスクリプト。アプリ（3200番）と、架空の会員を選ぶページ（3201番）を起動する。
// アプリ本体にテスト用のログインを作らないために分けてある。ローカルの Supabase 以外では動かない
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { loadEnvFile } from "node:process";
import { createServerClient } from "@supabase/ssr";

loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("ローカルの Supabase に対してだけ使えます");
const app = "http://localhost:3200";
const people = { member1: "一般会員（架空 花子）", member2: "一般会員（架空 太郎）", treasurer: "会計担当者（会計 一郎）", admin: "管理者（管理 桜）" };

const next = spawn("npx", ["next", "dev", "-p", "3200"], { stdio: "inherit", env: { ...process.env, APP_BASE_URL: app } });
next.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => next.kill(signal));

createServer(async (req, res) => {
  const who = new URL(req.url, "http://localhost").pathname.slice(1);
  const mine = (req.headers.cookie ?? "").split(";").map((c) => c.trim().split("=")[0]).filter((n) => /^(sb-|kaikei_)/.test(n));
  if (who === "logout") return res.writeHead(303, { location: `${app}/login`, "set-cookie": mine.map((n) => `${n}=; Path=/; Max-Age=0`) }).end();
  if (!Object.hasOwn(people, who)) {
    const links = Object.entries(people).map(([id, label]) => `<p><a href="/${id}">${label}</a></p>`).join("") + `<p><a href="/logout">ログイン画面を見る（ログアウトした状態）</a></p>`;
    return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<meta name="viewport" content="width=device-width"><title>会員を選ぶ</title><body style="font:18px sans-serif;padding:2rem"><h1>どの会員で入りますか？</h1>${links}`);
  }
  const jar = [];
  const supabase = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: { getAll: () => [], setAll: (l) => void jar.push(...l) } });
  const { error } = await supabase.auth.signInWithPassword({ email: `test-${who}@keio.jp`, password: "local-test-only" });
  if (error) return res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end(`入れませんでした：${error.message}\nnpx supabase start と npx supabase db reset を試してください`);
  // 前に入っていた会員の Cookie を消してから入れ直す（Cookie はポートが違っても共有される）
  const old = mine.filter((n) => !jar.some((c) => c.name === n));
  res.writeHead(303, { location: app, "set-cookie": [...old.map((n) => `${n}=; Path=/; Max-Age=0`), ...jar.map((c) => `${c.name}=${c.value}; Path=/; SameSite=Lax`)] }).end();
}).listen(3201, "127.0.0.1", () => console.log("\n  会員を選ぶページ: http://localhost:3201\n"));
