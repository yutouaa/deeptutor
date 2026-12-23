import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, get, Server, type IncomingHttpHeaders, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acceptsBrotli, installStaticBrotli, StaticBrotli } from "@/lib/static-brotli";

const SCRIPT = "console.log('你好');\n".repeat(400);
let home: string;
let running: Server[];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "dt-static-"));
  const chunks = join(home, ".next", "static", "chunks", "app", "(workspace)", "chat", "[sessionId]");
  mkdirSync(chunks, { recursive: true });
  writeFileSync(join(home, ".next", "static", "chunks", "main-abc.js"), SCRIPT);
  writeFileSync(join(chunks, "page-abc.js"), SCRIPT);
  writeFileSync(join(home, ".next", "secret.json"), '{"secret":true}');
  running = [];
});

afterEach(async () => {
  await Promise.all(running.map((server) => new Promise((done) => server.close(done))));
  rmSync(home, { recursive: true, force: true });
});

async function start(listener: RequestListener): Promise<number> {
  const server = createServer(listener);
  running.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return (server.address() as AddressInfo).port;
}

function request(port: number, path: string, headers: Record<string, string> = { "accept-encoding": "gzip, br" }, method = "GET") {
  return new Promise<{ headers: IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    get({ host: "127.0.0.1", port, path, headers, method, agent: false }, (response) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("end", () => resolve({ headers: response.headers, body: Buffer.concat(parts) }));
    }).on("error", reject);
  });
}

describe("StaticBrotli", () => {
  let files: StaticBrotli;
  let port: number;
  beforeEach(async () => {
    files = new StaticBrotli(join(home, ".next", "static"));
    port = await start((req, res) => {
      if (!files.serve(req, res)) res.end("next");
    });
  });
  const asked = async (...args: Parameters<typeof request> extends [number, ...infer Rest] ? Rest : never) => {
    const first = await request(port, ...args);
    await files.settled();
    return { first, second: await request(port, ...args) };
  };

  it("第一次交给 Next，压好之后发 brotli，内容一样", async () => {
    const { first, second } = await asked("/_next/static/chunks/main-abc.js");
    expect(first.body.toString()).toBe("next");
    expect(second.headers["content-encoding"]).toBe("br");
    expect(second.headers["content-type"]).toBe("application/javascript; charset=UTF-8");
    expect(second.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(second.headers.vary).toBe("Accept-Encoding");
    expect(brotliDecompressSync(second.body).toString()).toBe(SCRIPT);
  });

  it("认得路由文件名里的括号、方括号和它们的转义写法", async () => {
    const { second } = await asked("/_next/static/chunks/app/(workspace)/chat/%5BsessionId%5D/page-abc.js?v=1");
    expect(brotliDecompressSync(second.body).toString()).toBe(SCRIPT);
  });

  it("HEAD 只回头部", async () => {
    await asked("/_next/static/chunks/main-abc.js");
    const head = await request(port, "/_next/static/chunks/main-abc.js", { "accept-encoding": "br" }, "HEAD");
    expect(head.headers["content-encoding"]).toBe("br");
    expect(head.body.length).toBe(0);
  });

  it.each([
    ["不收 brotli", "/_next/static/chunks/main-abc.js", { "accept-encoding": "gzip" }],
    ["只要一段", "/_next/static/chunks/main-abc.js", { "accept-encoding": "br", range: "bytes=0-9" }],
    ["条件请求", "/_next/static/chunks/main-abc.js", { "accept-encoding": "br", "if-none-match": '"x"' }],
    ["不存在", "/_next/static/chunks/none.js", { "accept-encoding": "br" }],
    ["大小写不同", "/_next/static/chunks/MAIN-abc.js", { "accept-encoding": "br" }],
    ["跳出目录", "/_next/static/../secret.json", { "accept-encoding": "br" }],
    ["转义后跳出目录", "/_next/static/%2e%2e/secret.json", { "accept-encoding": "br" }],
    ["转义的斜杠", "/_next/static/..%2fsecret.json", { "accept-encoding": "br" }],
    ["坏的转义", "/_next/static/%zz.js", { "accept-encoding": "br" }],
    ["不是静态文件", "/api/plans/me.json", { "accept-encoding": "br" }],
  ])("%s：一直交给 Next", async (_name, path, headers) => {
    const { second } = await asked(path, headers as Record<string, string>);
    expect(second.body.toString()).toBe("next");
  });
});

it("启动后才冒出来的文件不认：名单只在启动时列一次", async () => {
  const files = new StaticBrotli(join(home, ".next", "static"));
  writeFileSync(join(home, ".next", "static", "chunks", "late.js"), SCRIPT);
  const port = await start((req, res) => {
    if (!files.serve(req, res)) res.end("next");
  });
  await request(port, "/_next/static/chunks/late.js");
  await files.settled();
  expect((await request(port, "/_next/static/chunks/late.js")).body.toString()).toBe("next");
});

it("老版本 Node 没有 getBuiltinModule：什么都不装，也不报错", () => {
  const emit = Server.prototype.emit;
  vi.stubGlobal("process", Object.assign(Object.create(process), { getBuiltinModule: undefined }));
  try {
    expect(() => installStaticBrotli()).not.toThrow();
    expect(Server.prototype.emit).toBe(emit);
  } finally {
    vi.unstubAllGlobals();
    Server.prototype.emit = emit;
  }
});

it("只在明确接受时用 brotli", () => {
  expect(acceptsBrotli("gzip, deflate, br, zstd")).toBe(true);
  expect(acceptsBrotli("br;q=0.8")).toBe(true);
  expect(acceptsBrotli("gzip, br;q=0")).toBe(false);
  expect(acceptsBrotli("brotli")).toBe(false);
  expect(acceptsBrotli(undefined)).toBe(false);
});

it("装到 http 服务上之后，其他请求照旧走到原来的处理函数", async () => {
  const emit = Server.prototype.emit;
  vi.spyOn(process, "cwd").mockReturnValue(home);
  vi.stubEnv("DEEPTUTOR_BUILT_DIST_DIR", ".next");
  try {
    installStaticBrotli();
    const port = await start((_req, res) => res.end("next"));
    expect((await request(port, "/chat")).body.toString()).toBe("next");
    await request(port, "/_next/static/chunks/main-abc.js");
    await vi.waitFor(async () => {
      const { headers } = await request(port, "/_next/static/chunks/main-abc.js");
      expect(headers["content-encoding"]).toBe("br");
    });
  } finally {
    Server.prototype.emit = emit;
    vi.unstubAllEnvs();
  }
});
