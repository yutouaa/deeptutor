// 学生版端到端测试的共用常量：端口、运行目录、管理员账号。
// 运行目录的默认值要和 stack/run-stack.mjs 保持一致。
import os from "node:os";
import path from "node:path";

export const RELAY_PORT = Number(process.env.E2E_RELAY_PORT || 9100);
export const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT || 8001);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT || 3782);

export const RELAY_URL = `http://127.0.0.1:${RELAY_PORT}`;
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

export const E2E_HOME =
  process.env.E2E_HOME || path.join(os.tmpdir(), "deeptutor-student-e2e");
export const E2E_PYTHON =
  process.env.E2E_PYTHON || (process.platform === "win32" ? "python" : "python3");

export const ADMIN_USERNAME = "e2e-admin";
export const ADMIN_PASSWORD = "admin-pass-123";

/** 管理员给学生的初始密码，和学生自己改后的密码。 */
export const ASSIGNED_PASSWORD = "assigned-pass-1";
export const OWN_PASSWORD = "my-own-pass-2";
