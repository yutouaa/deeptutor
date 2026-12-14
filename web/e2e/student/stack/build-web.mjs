// 为学生版端到端测试构建前端：构建目录独立（.next-e2e，已被 git 忽略），不碰开发用的 .next。
// 用 Node 写而不是 package.json 里的 `VAR=x cmd`，这样 Windows 的 cmd 也能跑。
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const result = spawnSync(process.execPath, [path.join(webRoot, "scripts", "build.mjs")], {
  cwd: webRoot,
  stdio: "inherit",
  env: {
    ...process.env,
    DEEPTUTOR_NEXT_DIST_DIR: process.env.E2E_WEB_DIST_DIR || ".next-e2e",
    // 登录开关在构建时写进前端，必须和运行时一致。
    NEXT_PUBLIC_AUTH_ENABLED: "true",
  },
});
process.exit(result.status ?? 1);
