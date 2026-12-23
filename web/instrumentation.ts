/** Next 在服务端进程启动时调用一次。 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { installStaticBrotli } = await import("./lib/static-brotli");
  installStaticBrotli();
}
