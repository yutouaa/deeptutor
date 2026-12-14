// 学生版端到端测试的整套环境：模拟中转站 + 后端 + 前端，一个进程管起来。
//
// Playwright 的 webServer 只认「一个命令、一个就绪地址」，所以这里先把三样依次拉起，前端就绪后
// 才算完成；收到结束信号时一起关掉。每次启动都会清空并重建测试专用的运行目录，所以账号、套餐、
// 聊天记录都从零开始，和上一次运行互不影响。
//
// 环境变量（都有默认值）：
//   E2E_PYTHON        后端用的 Python，默认 python3（Windows 上是 python）
//   E2E_HOME          运行目录，默认系统临时目录下的 deeptutor-student-e2e
//   E2E_RELAY_PORT    模拟中转站端口，默认 9100
//   E2E_BACKEND_PORT  后端端口，默认 8001
//   E2E_WEB_PORT      前端端口，默认 3782
//   E2E_WEB_DIST_DIR  前端构建目录，默认 .next-e2e（先用 `npm run e2e:student:build` 构建）
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..", "..", "..");
const repoRoot = path.resolve(webRoot, "..");

const python = process.env.E2E_PYTHON || (process.platform === "win32" ? "python" : "python3");
const home = process.env.E2E_HOME || path.join(os.tmpdir(), "deeptutor-student-e2e");
const relayPort = Number(process.env.E2E_RELAY_PORT || 9100);
const backendPort = Number(process.env.E2E_BACKEND_PORT || 8001);
const webPort = Number(process.env.E2E_WEB_PORT || 3782);
const distDir = process.env.E2E_WEB_DIST_DIR || ".next-e2e";

/** @type {import("node:child_process").ChildProcess[]} */
const children = [];
let stopping = false;

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 1500).unref();
}
process.on("SIGTERM", () => stopAll(0));
process.on("SIGINT", () => stopAll(0));

function start(name, command, args, options = {}) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
  const prefix = `[${name}] `;
  const relay = (stream, sink) =>
    stream.on("data", (chunk) =>
      sink.write(
        String(chunk)
          .split("\n")
          .filter(Boolean)
          .map((line) => prefix + line)
          .join("\n") + "\n",
      ),
    );
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  child.on("exit", (code, signal) => {
    if (!stopping) {
      console.error(`${prefix}退出了（code=${code} signal=${signal}），整套环境一起关掉`);
      stopAll(1);
    }
  });
  children.push(child);
  return child;
}

function waitForPort(port, label, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, "127.0.0.1");
      socket.once("connect", () => {
        socket.destroy();
        resolve(undefined);
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() > deadline) reject(new Error(`${label} 没有在 ${timeoutMs / 1000} 秒内监听 ${port}`));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

/** 端口已经有人在听，就直接报错：否则会把测试跑到别人正在用的服务上，还可能改掉他的数据。 */
function assertPortFree(port, label) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      reject(new Error(`${label}的端口 ${port} 已经被占用：先停掉占着它的服务，或用 E2E_*_PORT 换一个端口`));
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(undefined);
    });
  });
}

async function main() {
  await assertPortFree(relayPort, "模拟中转站");
  await assertPortFree(backendPort, "后端");
  await assertPortFree(webPort, "前端");
  if (!existsSync(path.join(webRoot, distDir))) {
    console.error(`找不到前端构建目录 ${distDir}：先在 web/ 下运行 npm run e2e:student:build`);
    process.exit(1);
  }

  // 运行目录从零开始。只认我们自己建的目录，避免误删别处。
  rmSync(home, { recursive: true, force: true });
  mkdirSync(path.join(home, "data", "user", "settings"), { recursive: true });
  mkdirSync(path.join(home, "data", "user", "workspace"), { recursive: true });
  writeFileSync(
    path.join(home, "data", "user", "settings", "main.yaml"),
    "system:\n  language: en\nlogging:\n  level: WARNING\n",
  );

  start("relay", process.execPath, [path.join(here, "mock-relay.mjs")], {
    env: { ...process.env, MOCK_RELAY_PORT: String(relayPort) },
  });
  await waitForPort(relayPort, "模拟中转站");

  start("backend", python, [path.join(here, "backend.py")], {
    cwd: home,
    env: {
      ...process.env,
      DEEPTUTOR_HOME: home,
      PYTHONPATH: repoRoot,
      AUTH_ENABLED: "true",
      BACKEND_PORT: String(backendPort),
      MOCK_RELAY_URL: `http://127.0.0.1:${relayPort}/v1`,
      PYTHONUNBUFFERED: "1",
    },
  });
  await waitForPort(backendPort, "后端");

  start("web", process.execPath, [path.join(webRoot, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(webPort)], {
    cwd: webRoot,
    env: {
      ...process.env,
      DEEPTUTOR_NEXT_DIST_DIR: distDir,
      DEEPTUTOR_API_BASE_URL: `http://127.0.0.1:${backendPort}`,
      DEEPTUTOR_AUTH_ENABLED: "true",
      NEXT_PUBLIC_AUTH_ENABLED: "true",
    },
  });
  await waitForPort(webPort, "前端");
  console.log(`学生版测试环境就绪：前端 :${webPort}，后端 :${backendPort}，模拟中转站 :${relayPort}，目录 ${home}`);
}

main().catch((error) => {
  console.error(String(error));
  stopAll(1);
});
