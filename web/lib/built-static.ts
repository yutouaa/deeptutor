/**
 * 正式构建产出的静态文件（`/_next/static/*`）在磁盘上的位置，只在服务端用。
 *
 * 构建目录的名字在 next.config.js 里写进产物：独立部署时进程的当前目录是 server.js 所在的目录，
 * 用 `next start` 时是 web/，两种情况下静态文件都在「当前目录/构建目录/static」。
 *
 * node 内置模块走 getBuiltinModule：直接 import 的话，构建时的依赖追踪会看到「读某个算出来的目录」，
 * 把整个 web/ 都当成运行时文件打进独立部署包。
 */
export const nodeBuiltin = <T extends keyof NodeBuiltins>(name: T): NodeBuiltins[T] =>
  process.getBuiltinModule(name as never) as NodeBuiltins[T];

interface NodeBuiltins {
  "node:fs": typeof import("node:fs");
  "node:http": typeof import("node:http");
  "node:path": typeof import("node:path");
  "node:zlib": typeof import("node:zlib");
}

export function builtStaticDir(): string {
  return nodeBuiltin("node:path").join(
    process.cwd(),
    process.env.DEEPTUTOR_BUILT_DIST_DIR || ".next",
    "static",
  );
}
