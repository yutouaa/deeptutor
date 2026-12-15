import type { MetadataRoute } from "next";

/**
 * 「添加到主屏幕」用的清单：让手机把 DeepTutor 当成一个应用放在桌面，点开就是全屏，没有地址栏。
 *
 * 只有清单，没有 service worker：不缓存任何页面或接口，登录状态、套餐余额永远走服务器，
 * 不会出现装上之后看到旧数据；代价是断网时打不开，学生版本来就离不开网络。
 *
 * 清单要在没带登录 cookie 的情况下也读得到（浏览器取清单时默认不带 cookie），
 * 所以 `lib/proxy-policy.ts` 把 `.webmanifest` 列为公开静态文件。
 * `start_url` 是 `/`：学生被送到聊天，管理员被送到后台，过期的登录被送到登录页。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "DeepTutor",
    short_name: "DeepTutor",
    description: "DeepTutor 学习伴侣：拍照问题目，一步步讲给你听",
    lang: "zh-CN",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/brand/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/brand/pwa-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
