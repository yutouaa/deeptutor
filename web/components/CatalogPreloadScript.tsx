import { builtStaticDir, nodeBuiltin } from "@/lib/built-static";

/** 同 context/app-shell-storage.ts 的 LANGUAGE_STORAGE_KEY；那是客户端模块，服务端组件拿不到它的值。 */
const LANGUAGE_KEY = "deeptutor-language";

/** i18n/core.ts 里给中文文案包起的块名，产物是 `static/chunks/catalog-zh.<哈希>.js`。 */
const CATALOG_CHUNK = /^catalog-zh\.[\w-]+\.js$/;

function catalogUrl(): string | null {
  if (process.env.NODE_ENV !== "production") return null;
  try {
    const name = nodeBuiltin("node:fs")
      .readdirSync(nodeBuiltin("node:path").join(builtStaticDir(), "chunks"))
      .find((file) => CATALOG_CHUNK.test(file));
    return name ? `/_next/static/chunks/${name}` : null;
  } catch {
    return null;
  }
}

/**
 * 用中文的浏览器，一拿到 HTML 就开始下中文文案包。
 *
 * 整页要等它才能画出来，它又是首次打开时最大的一个文件；原来要等脚本下完、跑起来才想到去下，
 * 慢手机上白等半秒。这里只是提前下载，之后 i18n/core.ts 照常加载，直接用上已经下好的那份。
 */
export default function CatalogPreloadScript() {
  const url = catalogUrl();
  if (!url) return null;
  const script = `try{if(localStorage.getItem(${JSON.stringify(LANGUAGE_KEY)})==="zh"){var l=document.createElement("link");l.rel="preload";l.as="script";l.href=${JSON.stringify(url)};document.head.appendChild(l)}}catch(e){}`;
  return <script dangerouslySetInnerHTML={{ __html: script }} suppressHydrationWarning />;
}
