import { apiFetch, apiUrl } from "@/lib/api";
import type { AccountRole } from "@/lib/account-role";

export type AccountPreset = "standard" | "learner" | "custom" | "student";

export interface UserRecord {
  id: string;
  username: string;
  role: AccountRole;
  created_at: string;
  disabled?: boolean;
  /** Avatar marker: "", "icon:<name>:<color>", or "img:<version>". */
  avatar?: string;
  preset?: AccountPreset;
  /** A student's grade, 1 (小学一年级) to 12 (高三); null when not set or not a student. */
  grade?: number | null;
  book_permission?: {
    create: boolean;
    default: "none" | "read";
    books: Record<string, "none" | "read" | "edit">;
  };
}

export interface LearnerProfile {
  age?: number;
  grade_level?: string;
  curriculum?: string;
  language?: string;
  reading_level?: string;
  explanation_style?: string;
}

export async function getLearnerProfile(
  username: string,
): Promise<LearnerProfile | null> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/learner-profile`),
  );
  if (!res.ok) throw new Error("Failed to fetch learner profile");
  const data = (await res.json()) as {
    learner_profile?: LearnerProfile | null;
  };
  return data.learner_profile ?? null;
}

export async function setLearnerProfile(
  username: string,
  profile: LearnerProfile,
): Promise<LearnerProfile | null> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/learner-profile`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Failed to save learner profile");
  }
  const data = (await res.json()) as {
    learner_profile?: LearnerProfile | null;
  };
  return data.learner_profile ?? null;
}

export async function listUsers(): Promise<UserRecord[]> {
  const res = await apiFetch(apiUrl("/api/auth/users"));
  if (!res.ok) throw new Error("Failed to fetch users");
  return res.json();
}

export async function deleteUser(username: string): Promise<void> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}`),
    {
      method: "DELETE",
    },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Failed to delete user");
  }
}

export interface UserBatchResult {
  row?: number;
  username: string;
  ok: boolean;
  error?: string | null;
  user?: CreatedUser;
}

export interface UserImportResult {
  ok: boolean;
  created_count: number;
  failed_count: number;
  results: UserBatchResult[];
}

export interface UserBatchDeleteResult {
  ok: boolean;
  deleted_count: number;
  failed_count: number;
  results: Omit<UserBatchResult, "row">[];
}

export async function importUsers(file: File): Promise<UserImportResult> {
  const body = new FormData();
  body.append("file", file);
  const res = await apiFetch(apiUrl("/api/auth/users/import"), {
    method: "POST",
    body,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { detail?: unknown };
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Failed to import users",
    );
  }
  return (await res.json()) as UserImportResult;
}

export async function deleteUsers(
  usernames: string[],
): Promise<UserBatchDeleteResult> {
  const res = await apiFetch(apiUrl("/api/auth/users/batch-delete"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usernames }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { detail?: unknown };
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Failed to delete users",
    );
  }
  return (await res.json()) as UserBatchDeleteResult;
}

/** The server's own words for a refused request, or `fallback` when it gave none. */
async function refusalMessage(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { detail?: unknown };
  const detail = data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length > 0 && detail[0]?.msg) {
    return String(detail[0].msg);
  }
  return fallback;
}

/**
 * Give an account a new password (administrator only). Every login the account
 * holds ends at once, and its owner must choose their own password at the next
 * sign-in.
 */
export async function resetUserPassword(
  username: string,
  newPassword: string,
): Promise<void> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/password`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ new_password: newPassword }),
    },
  );
  if (!res.ok) throw new Error(await refusalMessage(res, "Failed to reset password"));
}

/**
 * Suspend or restore an account. A suspended account cannot sign in and loses
 * the logins it holds; its data and plan are kept.
 */
export async function setUserDisabled(
  username: string,
  disabled: boolean,
): Promise<void> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/disabled`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ disabled }),
    },
  );
  if (!res.ok) throw new Error(await refusalMessage(res, "Failed to update the account"));
}

/** Set (or, with null, clear) one student's grade (administrator only). */
export async function setStudentGrade(
  username: string,
  grade: number | null,
): Promise<void> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/grade`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grade }),
    },
  );
  if (!res.ok) throw new Error(await refusalMessage(res, "Failed to save the grade"));
}

export async function setUserRole(
  username: string,
  role: AccountRole,
): Promise<void> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/role`),
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Failed to update role");
  }
}

export interface CreatedUser {
  user_id: string;
  username: string;
  role: AccountRole;
  is_admin: boolean;
  preset: AccountPreset;
}

export async function createUser(
  username: string,
  password: string,
  preset: AccountPreset = "standard",
  grade: number | null = null,
): Promise<CreatedUser> {
  const res = await apiFetch(apiUrl("/api/auth/users"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // 年级只有学生才有：别的账号不发这个字段（后端会拒绝）。
    body: JSON.stringify({ username, password, preset, ...(grade != null ? { grade } : {}) }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail) && detail.length > 0 && detail[0]?.msg
          ? String(detail[0].msg)
          : "Failed to create user";
    throw new Error(message);
  }
  return (await res.json()) as CreatedUser;
}

/** 一个学生的家长链接：`path` 是站内路径（`/parent/<口令>`），没有链接时是 null。 */
export interface ParentLinkInfo {
  active: boolean;
  path: string | null;
  created_at: string | null;
}

/** 管理员看一个学生现在有没有家长链接，有的话链接是什么。 */
export async function getParentLink(username: string): Promise<ParentLinkInfo> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/parent-link`),
  );
  if (!res.ok) throw new Error(await refusalMessage(res, "Failed to load the parent link"));
  return (await res.json()) as ParentLinkInfo;
}

/** 生成一个新的家长链接；以前发出去的旧链接同时作废。 */
export async function createParentLink(username: string): Promise<ParentLinkInfo> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/parent-link`),
    { method: "POST" },
  );
  if (!res.ok) throw new Error(await refusalMessage(res, "Failed to update the parent link"));
  return (await res.json()) as ParentLinkInfo;
}

/** 关掉家长链接：地址立刻打不开。 */
export async function revokeParentLink(username: string): Promise<void> {
  const res = await apiFetch(
    apiUrl(`/api/auth/users/${encodeURIComponent(username)}/parent-link`),
    { method: "DELETE" },
  );
  if (!res.ok) throw new Error(await refusalMessage(res, "Failed to update the parent link"));
}
