import i18n, { type Resource } from "i18next";
import { initReactI18next } from "react-i18next";

import { normalizeLanguage, type AppLanguage } from "./languages";

export { APP_LANGUAGES, isAppLanguage, normalizeLanguage } from "./languages";
export type { AppLanguage } from "./languages";

let _initialized = false;

/**
 * 应用里用这个：启动时不带任何文案，要用哪种语言就由 ensureLanguage 去下。
 * 英文整包（约 120KB 压缩后）不再塞进每个页面都要下载的根外壳；中文有完整的键，
 * 用中文的人根本用不到它，见 ensureLanguage。
 */
export function configureI18n(language?: unknown, resources: Resource = {}) {
  if (_initialized) return i18n;

  i18n.use(initReactI18next).init({
    resources,
    lng: normalizeLanguage(language),
    fallbackLng: "en",
    // Use a single default namespace to keep lookups simple.
    // We intentionally keep keySeparator disabled so keys like "Generating..." remain valid.
    // nsSeparator too: keys like "Query:" or "http://localhost:8080" would otherwise split as ns:key.
    defaultNS: "app",
    ns: ["app"],
    keySeparator: false,
    nsSeparator: false,
    interpolation: {
      escapeValue: false,
    },
    returnEmptyString: false,
    returnNull: false,
  });

  _initialized = true;
  return i18n;
}

// 中文的键和英文逐条对齐（i18n:parity 守着，tests/i18n-zh-covers-english.spec.ts 再钉一次），
// 所以只有中文可以不下载英文兜底；其他语言有可能缺键，仍然跟着加载英文。
const SELF_SUFFICIENT_LANGUAGES: ReadonlySet<AppLanguage> = new Set(["zh"]);

async function ensureEnglish() {
  if (i18n.hasResourceBundle("en", "app")) return;
  const enApp = (await import("@/locales/en/app.json")).default;
  i18n.addResourceBundle("en", "app", enApp, true, true);
}

export async function ensureLanguage(language: AppLanguage) {
  if (!SELF_SUFFICIENT_LANGUAGES.has(language)) await ensureEnglish();
  if (i18n.hasResourceBundle(language, "app")) return;

  if (language === "zh") {
    // 块名给 components/CatalogPreloadScript.tsx 认：它让浏览器提前下载这一个文件。
    const zhApp = (await import(/* webpackChunkName: "catalog-zh" */ "@/locales/zh/app.json")).default;
    // 键是平的，不用逐条深拷贝（七千多条，慢手机上要几十毫秒）。
    i18n.addResourceBundle("zh", "app", zhApp, false, true);
  }

  if (language === "zh-tw") {
    const zhTwApp = (await import("@/locales/zh-tw/app.json")).default;
    i18n.addResourceBundle("zh-tw", "app", zhTwApp, true, true);
  }

  if (language === "fr") {
    const frApp = (await import("@/locales/fr/app.json")).default;
    i18n.addResourceBundle("fr", "app", frApp, true, true);
  }

  if (language === "de") {
    const deApp = (await import("@/locales/de/app.json")).default;
    i18n.addResourceBundle("de", "app", deApp, true, true);
  }

  if (language === "uk") {
    const ukApp = (await import("@/locales/uk/app.json")).default;
    i18n.addResourceBundle("uk", "app", ukApp, true, true);
  }

  if (language === "pl") {
    const plApp = (await import("@/locales/pl/app.json")).default;
    i18n.addResourceBundle("pl", "app", plApp, true, true);
  }

  if (language === "pt") {
    const ptApp = (await import("@/locales/pt/app.json")).default;
    i18n.addResourceBundle("pt", "app", ptApp, true, true);
  }

  if (language === "vi") {
    const viApp = (await import("@/locales/vi/app.json")).default;
    i18n.addResourceBundle("vi", "app", viApp, true, true);
  }

  if (language === "ja") {
    const jaApp = (await import("@/locales/ja/app.json")).default;
    i18n.addResourceBundle("ja", "app", jaApp, true, true);
  }
  if (language === "tr") {
    const trApp = (await import("@/locales/tr/app.json")).default;
    i18n.addResourceBundle("tr", "app", trApp, true, true);
  }
  if (language === "ko") {
    const koApp = (await import("@/locales/ko/app.json")).default;
    i18n.addResourceBundle("ko", "app", koApp, true, true);
  }
  if (language === "it") {
    const itApp = (await import("@/locales/it/app.json")).default;
    i18n.addResourceBundle("it", "app", itApp, true, true);
  }
  if (language === "hu") {
    const huApp = (await import("@/locales/hu/app.json")).default;
    i18n.addResourceBundle("hu", "app", huApp, true, true);
  }
  if (language === "ru") {
    const ruApp = (await import("@/locales/ru/app.json")).default;
    i18n.addResourceBundle("ru", "app", ruApp, true, true);
  }

}
