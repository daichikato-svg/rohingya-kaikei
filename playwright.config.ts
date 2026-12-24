import { defineConfig, devices } from "@playwright/test";

// ローカルの Supabase（npx supabase start）に対して実行する。DB は各ファイルの最初に初期化される。
// iPhone Safari と同じ WebKit で動かす手順は docs/setup.md の「手元で動かす」を参照
const browserName = process.env.E2E_BROWSER === "webkit" ? "webkit" : "chromium";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure", locale: "ja-JP", timezoneId: "Asia/Tokyo" },
  projects: process.env.SCREENSHOTS === "1"
    // 画面の目視確認用のスクリーンショット（npm run test:screenshots）。通常の E2E とは分けて、このときだけ動かす
    ? [{ name: "screenshots", testDir: "tests/screenshots", use: { browserName: "chromium" } }]
    : [{ name: "iphone", use: { ...devices["iPhone 15"], browserName } }],
  webServer: { command: "npm run build && npm run start -- -p 3100", url: "http://localhost:3100/login", reuseExistingServer: false,
    env: { APP_ENV: "development", APP_BASE_URL: "http://localhost:3100", LOCAL_SMTP_PORT: "54325", DEV_MAIL_ALLOWLIST: "test-member1@keio.jp,new-address@example.com" },
    timeout: 180_000 },
});
