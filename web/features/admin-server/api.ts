import type { components } from "@/contracts/generated/api";
import { downloadExcel } from "@/features/admin-data/api";
import { apiUrl, requestJson } from "@/shared/api/client";

type Schemas = components["schemas"];
export type ServerLoad = Schemas["ServerLoad"];
export type LoadPoint = Schemas["LoadPoint"];
export type LoadIncident = Schemas["LoadIncident"];
export type ServerSample = Schemas["ServerSample"];
export type ServerMoment = Schemas["ServerMoment"];
export type IncidentScene = Schemas["IncidentScene"];
export type RangeKey = ServerLoad["range"];

const ROOT = "/api/server-load";

const query = (range: RangeKey, until: string | null) =>
  new URLSearchParams({ range, ...(until ? { until } : {}) }).toString();

export const fetchServerLoad = (range: RangeKey, until: string | null) =>
  requestJson<ServerLoad>(apiUrl(`${ROOT}?${query(range, until)}`), { cache: "no-store" });

export const fetchMoment = (at: string, seconds: number) =>
  requestJson<ServerMoment>(apiUrl(`${ROOT}/moment?${new URLSearchParams({ at, seconds: String(seconds) })}`), {
    cache: "no-store",
  });

export const fetchIncident = (id: number) =>
  requestJson<IncidentScene>(apiUrl(`${ROOT}/incidents/${id}`), { cache: "no-store" });

/** 下载同一段时间的 Excel：走势、卡顿和异常的现场。里面没有学生的名字。 */
export const downloadServerWorkbook = (range: RangeKey, until: string | null) =>
  downloadExcel(`${ROOT}/export?${query(range, until)}`);
