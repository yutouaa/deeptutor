import { execFileSync } from "node:child_process";
import path from "node:path";

import { request } from "@playwright/test";

import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  BACKEND_URL,
  E2E_HOME,
  E2E_PYTHON,
} from "./env";

/**
 * 环境就绪之后（webServer 已经起来）做一次性的准备：
 * 1. 注册第一个账号，它自动成为管理员；
 * 2. 建好学生套餐模板，模板编号放进环境变量 E2E_PLAN_TEMPLATE，worker 进程继承它。
 * 学生账号和开通套餐由各个用例按需创建（见 helpers.ts），互不共用。
 */
export default async function globalSetup(): Promise<void> {
  const api = await request.newContext({ baseURL: BACKEND_URL });
  const registered = await api.post("/api/auth/register", {
    data: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  });
  if (registered.status() !== 201) {
    throw new Error(`注册管理员失败：${registered.status()} ${await registered.text()}`);
  }
  await api.dispose();

  const seed = path.join(__dirname, "stack", "seed_plan.py");
  const repoRoot = path.resolve(__dirname, "..", "..", "..");
  const output = execFileSync(E2E_PYTHON, [seed], {
    cwd: E2E_HOME,
    env: {
      ...process.env,
      DEEPTUTOR_HOME: E2E_HOME,
      PYTHONPATH: repoRoot,
      AUTH_ENABLED: "true",
    },
    encoding: "utf8",
  });
  const last = output.trim().split("\n").pop() ?? "";
  JSON.parse(last); // 不是 JSON 就在这里报错，而不是在用例里找不到套餐
  process.env.E2E_PLAN_TEMPLATE = last;
}
