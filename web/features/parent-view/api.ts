import { apiFetch, apiUrl } from "@/shared/api/client";

/** 和后端 `deeptutor/api/routers/parent_view.py` 的 `ParentViewResponse` 同一个形状。 */
export interface ParentPeriod {
  days: number;
  questions: number;
}

export interface ParentDay {
  /** 北京时间的日历日，`YYYY-MM-DD`。 */
  date: string;
  questions: number;
}

/** 最近 `days` 天的做题情况：只有题数和次数，没有题目和作答。 */
export interface ParentStudy {
  days: number;
  /** 批改出对错的练习题数。 */
  answered: number;
  /** 其中第一次提交就答对的。 */
  first_try: number;
  /** 用「解题」模式看完整解答的次数。 */
  full_solutions: number;
}

export interface ParentQuota {
  /** ok / tight / week_exhausted / total_exhausted / expired / none / held */
  state: string;
  plan_name: string | null;
  total_percent: number | null;
  week_percent: number | null;
  expires_at: string | null;
  reset_at: string | null;
}

export interface ParentViewData {
  student_name: string;
  grade: number | null;
  generated_at: string;
  week: ParentPeriod;
  recent: ParentPeriod;
  last_asked_at: string | null;
  daily: ParentDay[];
  /** 后端读不到做题记录时是 null，页面就不显示这一栏，不报假的 0。 */
  study: ParentStudy | null;
  quota: ParentQuota | null;
}

export type ParentViewResult =
  | { kind: "ok"; data: ParentViewData }
  /** 口令不对、被撤销、被新链接换掉、学生被删或停用：后端一律答 404，页面也只说「失效了」。 */
  | { kind: "closed" }
  /** 后端暂时读不了（503）或网络不通：可以再试。 */
  | { kind: "unavailable" };

/**
 * 家长凭链接口令读孩子的使用情况。不带登录凭据（同一台手机上孩子的登录不该被带上），
 * 也不在 401 时跳去登录页：这一页本来就不用登录。
 */
export async function fetchParentView(
  token: string,
  signal?: AbortSignal,
): Promise<ParentViewResult> {
  try {
    const response = await apiFetch(apiUrl(`/api/parent-view/${encodeURIComponent(token)}`), {
      cache: "no-store",
      credentials: "omit",
      skipAuthRedirect: true,
      signal,
    });
    if (response.status === 404) return { kind: "closed" };
    if (!response.ok) return { kind: "unavailable" };
    return { kind: "ok", data: (await response.json()) as ParentViewData };
  } catch {
    return { kind: "unavailable" };
  }
}
