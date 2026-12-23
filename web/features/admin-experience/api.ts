import type { components } from "@/contracts/generated/api";
import { apiUrl, requestJson } from "@/shared/api/client";

export type ExperienceReport = components["schemas"]["ExperienceReport"];
export type StudentExperience = components["schemas"]["StudentExperience"];
export type ExperienceNumbers = components["schemas"]["ExperienceNumbers"];
export type TroubledQuestion = components["schemas"]["TroubledQuestion"];

export const fetchExperience = (days: number) =>
  requestJson<ExperienceReport>(apiUrl(`/api/plans/admin/experience?days=${days}`), { cache: "no-store" });
