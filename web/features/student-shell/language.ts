import {
  resolveResponseLanguage,
  writeStoredLanguage,
  writeStoredResponseLanguage,
} from "@/context/app-shell-storage";
import { isAppLanguage, type AppLanguage } from "@/i18n/languages";
import { apiFetch, apiUrl } from "@/shared/api/client";

/** What a student sees when the server cannot say: the beta is for Chinese-speaking classes. */
export const STUDENT_FALLBACK_LANGUAGE: AppLanguage = "zh";

/**
 * Put this browser on the language of the account that just signed in.
 *
 * The app normally keeps whatever language the browser last used and only asks
 * the server when the browser has none. A student's browser has always met the
 * login page first, which saves the deployment's default, so the language the
 * server seeded for the account would never be picked up — and a student has
 * no language setting to fix it with. So at sign-in the account's own languages
 * win, and Chinese is the answer when the server cannot give one.
 */
export async function adoptStudentLanguage(): Promise<void> {
  let language: AppLanguage = STUDENT_FALLBACK_LANGUAGE;
  let responseLanguage: string | null = null;
  try {
    const response = await apiFetch(apiUrl("/api/settings/ui"), { skipAuthRedirect: true });
    if (response.ok) {
      const payload = (await response.json()) as {
        language?: unknown;
        response_language?: unknown;
      };
      if (isAppLanguage(payload.language)) language = payload.language;
      if (typeof payload.response_language === "string") {
        responseLanguage = payload.response_language;
      }
    }
  } catch {
    // Offline or a slow server must not hold up sign-in: use the fallback.
  }
  writeStoredLanguage(language);
  writeStoredResponseLanguage(resolveResponseLanguage(responseLanguage, language));
}
