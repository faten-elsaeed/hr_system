// بوابة جودة المتصفح الحقيقي: خادم ملفات ثابت محلي + Chromium headless.
// الـ API يُعترض بالكامل داخل الاختبارات (e2e/hr.spec.mjs) ببيانات وهمية،
// فلا يُلمس خادم العميل الحقيقي ولا أي بيانات حقيقية أبدًا.
import { defineConfig } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // محليًا يمكن تمرير Chromium موجود أصلًا: E2E_CHROMIUM_PATH=/path/to/chrome
    ...(process.env.E2E_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } }
      : {}),
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  }
});
