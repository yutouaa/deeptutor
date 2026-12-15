import enApp from "@/locales/en/app.json";
import { configureI18n } from "./core";

export * from "./core";

/**
 * 测试和旧代码用的入口：英文整包同步就位。应用本身不要从这里引入，
 * 否则英文整包又会回到每个页面都要下载的根外壳里（tests/i18n-no-eager-english.test.ts 守着）。
 */
export function initI18n(language?: unknown) {
  const instance = configureI18n(language, { en: { app: enApp } });
  // 应用的入口可能先一步初始化过（没带英文），这里补上。
  if (!instance.hasResourceBundle("en", "app")) {
    instance.addResourceBundle("en", "app", enApp, true, true);
  }
  return instance;
}
