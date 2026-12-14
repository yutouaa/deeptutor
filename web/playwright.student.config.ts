import { defineConfig, devices } from "@playwright/test";

import { WEB_PORT } from "./e2e/student/env";

// 学生版端到端测试：真后端 + 真前端 + 模拟中转站，只有模型是假的。
// 用法见 e2e/student/README.md。本机沙箱里的 Playwright 浏览器版本和依赖不一致时，
// 用 PW_CHROMIUM_PATH 指到一个现成的 Chromium。
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: "./e2e/student",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/student/global-setup.ts",
  outputDir: "test-results-student",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // CI 的机器只有两核，前端、后端、浏览器挤在一起时并发会让用例随机超时。
  workers: process.env.CI ? 1 : 2,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report-student" }]]
    : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node e2e/student/stack/run-stack.mjs",
    url: `http://127.0.0.1:${WEB_PORT}/login`,
    timeout: 240_000,
    // 每次都从干净的运行目录开始；已有的服务可能带着上一次的账号，不复用。
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], launchOptions } },
    // 学生多半用手机：同一批用例在手机尺寸上再跑一遍。
    { name: "phone", use: { ...devices["Pixel 5"], launchOptions } },
  ],
});
