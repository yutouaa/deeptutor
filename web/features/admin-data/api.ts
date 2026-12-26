import type { components } from "@/contracts/generated/api";
import { filenameFromDisposition } from "@/lib/content-disposition";
import { apiFetch, apiUrl, requestJson } from "@/shared/api/client";

type Schemas = components["schemas"];
export type DataOverview = Schemas["DataOverview"];
export type OverviewNumbers = Schemas["OverviewNumbers"];
export type UsageNumbers = Schemas["UsageNumbers"];
export type StudentRow = Schemas["StudentRow"];
export type StudentData = Schemas["StudentData"];
export type ModeCount = Schemas["ModeCount"];
export type UsageShare = Schemas["UsageShare"];

const ROOT = "/api/plans/admin/data";

export const fetchDataOverview = (days: number) =>
  requestJson<DataOverview>(apiUrl(`${ROOT}?days=${days}`), { cache: "no-store" });

export const fetchStudentData = (accountId: string, days: number) =>
  requestJson<StudentData>(apiUrl(`${ROOT}/students/${encodeURIComponent(accountId)}?days=${days}`), {
    cache: "no-store",
  });

/** 把后端做好的一个 Excel 存到电脑或手机上；没做成就抛错。 */
export async function downloadExcel(path: string): Promise<void> {
  const response = await apiFetch(apiUrl(path), { cache: "no-store" });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filenameFromDisposition(response.headers.get("content-disposition"), "deeptutor.xlsx");
  anchor.click();
  // 有的浏览器点完才开始读这个地址，等一下再收回。
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 下载同一段时间的 Excel：每天、每位学生、模型和中转站、每次调用。 */
export const downloadWorkbook = (days: number) => downloadExcel(`${ROOT}/export?days=${days}`);
