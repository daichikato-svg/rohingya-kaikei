import { mkdirSync, writeFileSync } from "node:fs";
import { devices, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { openAs, sql } from "../e2e/helpers";
import { buildSampleData, type SampleData } from "../e2e/sample-data";

// 全画面のスクリーンショットを、スマホ（390px）と PC（1280px）の幅で撮り、screenshots/ に置く。
// 見た目の比較（toHaveScreenshot）はせず、人が目で確かめるための画像。CI の artifact に上げる。
// 通常の E2E とは分け、SCREENSHOTS=1 のときだけ動く（playwright.config.ts）
test.describe.configure({ mode: "serial" });

const OUT = "screenshots";
const { userAgent, isMobile, hasTouch } = devices["iPhone 15"];
// 日付の入力欄などが日本語の表示になるようにする（会員のスマホと同じ）
const common = { locale: "ja-JP", timezoneId: "Asia/Tokyo" };
const VIEWPORTS: { name: string; options: BrowserContextOptions }[] = [
  { name: "sp390", options: { ...common, userAgent, isMobile, hasTouch, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } },
  { name: "pc1280", options: { ...common, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } },
];

let data: SampleData;
const overflow: string[] = [];

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  data = await buildSampleData(browser);
  mkdirSync(OUT, { recursive: true });
});

test.afterAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/horizontal-scroll.txt`, overflow.length ? overflow.join("\n") + "\n" : "横スクロールが出た画面はありません\n");
});

const fileName = (path: string) => path.replace(/^\//, "").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id").replace(/[/?=&]+/g, "_") || "home";

async function shoot(page: Page, dir: string, n: number, label: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 0) overflow.push(`${dir}/${label}: ${over}px`);
  // fullPage で撮ると、画面の下に固定したメニューが途中に写り込んで内容を隠すので、画面の高さをページ全体に広げてから撮る
  const size = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
  await page.screenshot({ path: `${OUT}/${dir}/${String(n).padStart(2, "0")}-${label}.png`, animations: "disabled" });
  await page.setViewportSize(size);
}

async function contextFrom(browser: Browser, page: Page, options: BrowserContextOptions) {
  const context = await browser.newContext({ ...options, storageState: await page.context().storageState() });
  return context.newPage();
}

for (const vp of VIEWPORTS) {
  test(`${vp.name}：会員の画面`, async ({ browser }) => {
    const page = await contextFrom(browser, data.member, vp.options);
    let n = 0;
    for (const path of data.memberPaths) {
      await page.goto(path);
      await shoot(page, `${vp.name}/member`, ++n, fileName(path));
    }
    if (vp.name === "sp390") {
      await page.goto("/");
      const menu = page.getByRole("button", { name: "メニューを開く" });
      if (await menu.isVisible()) {
        await menu.click();
        await shoot(page, `${vp.name}/member`, ++n, "menu-open");
      }
    }
    await page.goto("/expenses/00000000-0000-4000-8000-0000000000ff");
    await shoot(page, `${vp.name}/member`, ++n, "not-found");
    // 会員の画面の中のエラー：読み込みを一時的に拒否して、エラーの案内を出す
    sql("revoke select on public.notices from authenticated");
    try {
      await page.goto("/notices");
      await shoot(page, `${vp.name}/member`, ++n, "error");
    } finally {
      sql("grant select on public.notices to authenticated");
    }
    await page.context().close();
  });

  test(`${vp.name}：会計管理の画面`, async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await contextFrom(browser, data.admin, vp.options);
    let n = 0;
    for (const path of data.treasuryPaths) {
      await page.goto(path);
      await shoot(page, `${vp.name}/treasury`, ++n, fileName(path));
    }
    if (vp.name === "sp390") {
      await page.goto("/treasury");
      await page.getByRole("button", { name: "メニューを開く" }).click();
      await shoot(page, `${vp.name}/treasury`, ++n, "menu-open");
    }
    await page.goto("/treasury/expenses/00000000-0000-4000-8000-0000000000ff");
    await shoot(page, `${vp.name}/treasury`, ++n, "not-found");
    sql("revoke select on public.notices from authenticated");
    try {
      await page.goto("/treasury/notices");
      await shoot(page, `${vp.name}/treasury`, ++n, "error");
    } finally {
      sql("grant select on public.notices to authenticated");
    }
    await page.context().close();
  });

  test(`${vp.name}：ログイン・認証コード・404・エラー`, async ({ browser }) => {
    const anon = await (await browser.newContext(vp.options)).newPage();
    let n = 0;
    for (const path of ["/login", "/login?error=domain", "/login?next=%2Fexpenses", "/privacy", "/notify-email?token=broken", "/no-such-page"]) {
      await anon.goto(path);
      await shoot(anon, `${vp.name}/other`, ++n, fileName(path));
    }
    await anon.context().close();
    // 認証アプリを登録済みの会計担当者が、新しくログインした直後（認証コードの入力）
    const treasurer = await openAs(browser, "treasurer", vp.options);
    await treasurer.goto("/treasury");
    await treasurer.waitForURL(/\/mfa/);
    await shoot(treasurer, `${vp.name}/other`, ++n, "mfa");
    // 画面全体のエラー：会員情報の読み込みを一時的に拒否する
    sql("revoke select on public.user_roles from authenticated");
    try {
      await treasurer.goto("/mypage");
      await shoot(treasurer, `${vp.name}/other`, ++n, "error-root");
    } finally {
      sql("grant select on public.user_roles to authenticated");
    }
    await treasurer.context().close();
  });
}
