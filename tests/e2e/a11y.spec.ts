import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openAs } from "./helpers";
import { buildSampleData, type SampleData } from "./sample-data";

// 主な画面を axe で検査し、重大度が serious・critical の違反があれば失敗にする。
// ブラウザによって結果は変わらないので、Chromium だけで動かす（WebKit の回では飛ばす）
test.describe.configure({ mode: "serial" });
test.skip(process.env.E2E_BROWSER === "webkit", "axe の検査は Chromium だけで行う");

let data: SampleData;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  data = await buildSampleData(browser);
});

async function check(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${path} [${v.impact}] ${v.id}: ${v.help}\n${v.nodes.slice(0, 5).map((n) => `    ${n.target.join(" ")} ${n.failureSummary?.split("\n").slice(1).join(" ") ?? ""}`).join("\n")}`);
}

test("会員の画面", async () => {
  test.setTimeout(120_000);
  const found: string[] = [];
  for (const path of data.memberPaths) found.push(...(await check(data.member, path)));
  expect(found, "重大な違反がない").toEqual([]);
});

test("会計管理の画面", async () => {
  test.setTimeout(180_000);
  const found: string[] = [];
  for (const path of data.treasuryPaths) found.push(...(await check(data.admin, path)));
  expect(found, "重大な違反がない").toEqual([]);
});

test("ログイン・認証コード・404", async ({ page, browser }) => {
  const found: string[] = [];
  for (const path of ["/login", "/login?error=domain", "/no-such-page", "/notify-email?token=broken"]) found.push(...(await check(page, path)));
  found.push(...(await check(data.member, "/expenses/00000000-0000-4000-8000-0000000000ff")));
  const treasurer = await openAs(browser, "treasurer");
  await treasurer.goto("/treasury");
  await treasurer.waitForURL(/\/mfa/);
  found.push(...(await check(treasurer, new URL(treasurer.url()).pathname + new URL(treasurer.url()).search)));
  expect(found, "重大な違反がない").toEqual([]);
});

test("スマホのメニューを開いた状態", async ({ browser }) => {
  const page = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await data.admin.context().storageState() }).then((c) => c.newPage());
  await page.goto("/treasury");
  await page.getByRole("button", { name: "メニューを開く" }).click();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
