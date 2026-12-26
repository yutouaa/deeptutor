import { formatDate as formatLocaleDate, type Language } from "@/lib/datetime";

// Delegates to the shared locale mapping so a new UI language only has to be
// taught to lib/datetime; the guard here is for the empty or unparseable
// created_at that Intl would throw on.
export function formatJoinedDate(iso: string, lang: Language): string {
  if (!iso) return "—";
  try {
    return formatLocaleDate(new Date(iso), lang);
  } catch {
    return "—";
  }
}

/** 名单里写的日子：今年的不写年份。 */
export function formatJoinedDay(iso: string, lang: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getFullYear() !== new Date().getFullYear()) return formatJoinedDate(iso, lang);
  return formatLocaleDate(date, lang, { month: "short", day: "numeric" });
}
