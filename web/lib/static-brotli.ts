import type { IncomingMessage, ServerResponse } from "node:http";

import { builtStaticDir, nodeBuiltin } from "./built-static";

/**
 * 脚本、样式和文案包改用 brotli 发给浏览器。
 *
 * Next 自己只会 gzip，而且每个人每次下载都现压一遍。同样的文件用 brotli 的最高档，脚本小约 18%、
 * 中文文案包小约 23%，慢网络上首次打开直接受益；压好的结果留在内存里，服务器也不用再重复压。
 *
 * 每个文件第一次被要到时照旧由 Next 发，同时在后台压一份（一次只压一个，不和请求抢 CPU），
 * 之后就发压好的。文件名带内容哈希，同一个名字的内容不会变，所以不用管过期。
 * 只认启动时目录里真有的文件名（一字不差），别的地址碰不到磁盘，也占不了内存。
 * 任何一种不确定的情况（浏览器不收 brotli、要一段、带条件请求、没有这个文件）都原样交还给 Next。
 */
const PREFIX = "/_next/static/";
const CONTENT_TYPES: Record<string, string> = {
  js: "application/javascript; charset=UTF-8",
  css: "text/css; charset=UTF-8",
  json: "application/json; charset=UTF-8",
};

export class StaticBrotli {
  private readonly names: ReadonlySet<string>;
  private ready = new Map<string, Buffer>();
  /** 压过或正在压的。压不成的也留在这里，以后都由 Next 回答，不反复去试。 */
  private started = new Set<string>();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly root: string) {
    this.names = listFiles(root);
  }

  /** 能发就发掉并返回 true；返回 false 表示这个请求还是归 Next。 */
  serve(request: IncomingMessage, response: ServerResponse): boolean {
    const file = this.fileFor(request);
    if (!file) return false;
    const body = this.ready.get(file);
    if (!body) {
      this.compressLater(file);
      return false;
    }
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES[file.slice(file.lastIndexOf(".") + 1)],
      "Content-Encoding": "br",
      "Content-Length": body.length,
      "Cache-Control": "public, max-age=31536000, immutable",
      Vary: "Accept-Encoding",
    });
    response.end(request.method === "HEAD" ? undefined : body);
    return true;
  }

  /** 等后台这一批压完（测试用）。 */
  settled(): Promise<void> {
    return this.queue;
  }

  private fileFor(request: IncomingMessage): string | null {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (!request.url?.startsWith(PREFIX)) return null;
    const { headers } = request;
    if (headers.range || headers["if-none-match"] || headers["if-modified-since"]) return null;
    if (!acceptsBrotli(headers["accept-encoding"])) return null;
    let file: string;
    try {
      file = decodeURIComponent(request.url.slice(PREFIX.length).split("?", 1)[0]);
    } catch {
      return null;
    }
    return this.names.has(file) ? file : null;
  }

  private compressLater(file: string) {
    if (this.started.has(file)) return;
    this.started.add(file);
    this.queue = this.queue.then(async () => {
      try {
        this.ready.set(file, await compress(nodeBuiltin("node:path").join(this.root, file)));
      } catch {
        // 读不了或压不了：这个文件以后也由 Next 回答。
      }
    });
  }
}

/** 目录里能压的文件，写成网址里的样子（正斜杠）；目录不在就是空的。 */
function listFiles(root: string): Set<string> {
  try {
    return new Set(
      nodeBuiltin("node:fs")
        .readdirSync(root, { recursive: true, encoding: "utf8" })
        .map((file) => file.replaceAll("\\", "/"))
        .filter((file) => Object.hasOwn(CONTENT_TYPES, file.slice(file.lastIndexOf(".") + 1))),
    );
  } catch {
    return new Set();
  }
}

export function acceptsBrotli(header: string | string[] | undefined): boolean {
  return String(header ?? "")
    .split(",")
    .some((entry) => {
      const [name, ...parameters] = entry.trim().toLowerCase().split(/\s*;\s*/);
      return name === "br" && !parameters.some((parameter) => /^q=0(?:\.0*)?$/.test(parameter));
    });
}

async function compress(path: string): Promise<Buffer> {
  const source = await nodeBuiltin("node:fs").promises.readFile(path);
  const { brotliCompress, constants } = nodeBuiltin("node:zlib");
  return new Promise((resolve, reject) => {
    brotliCompress(
      source,
      {
        params: {
          [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
          [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
          [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
        },
      },
      (error, body) => (error ? reject(error) : resolve(body)),
    );
  });
}

/** Next 没有给静态文件留插口，只能在它的 http 服务收到请求时先看一眼。 */
export function installStaticBrotli(): void {
  // Node 20.16、22.3 才有；更早的版本照旧由 Next 发 gzip，不能因此起不来。
  if (typeof process.getBuiltinModule !== "function") return;
  const { Server } = nodeBuiltin("node:http");
  const files = new StaticBrotli(builtStaticDir());
  const emit = Server.prototype.emit;
  Server.prototype.emit = function (this: InstanceType<typeof Server>, event: string | symbol, ...args: unknown[]) {
    if (event === "request" && files.serve(args[0] as IncomingMessage, args[1] as ServerResponse)) {
      return true;
    }
    return emit.call(this, event, ...args);
  } as typeof emit;
}
