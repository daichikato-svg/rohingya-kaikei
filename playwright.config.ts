import { defineConfig, devices } from "@playwright/test";

// ローカルの Supabase（npx supabase start → npx supabase db reset）に対して実行する
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure", locale: "ja-JP", timezoneId: "Asia/Tokyo" },
  projects: [{ name: "iphone", use: { ...devices["iPhone 15"], browserName: "chromium" } }],
  webServer: { command: "npm run build && npm run start -- -p 3100", url: "http://localhost:3100/login", reuseExistingServer: false, timeout: 180_000 },
});
