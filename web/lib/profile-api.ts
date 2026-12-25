import { apiFetch, apiUrl } from "@/lib/api";
import type { AccountRole } from "@/lib/account-role";

export interface LearnerProfile {
  age?: number;
  grade_level?: string;
  curriculum?: string;
  language?: string;
  reading_level?: string;
  explanation_style?: string;
}

export async function getOwnLearnerProfile(): Promise<LearnerProfile | null> {
  const res = await apiFetch(apiUrl("/api/auth/profile/learner-profile"));
  if (!res.ok) throw new Error("Failed to fetch learner profile");
  const data = (await res.json()) as {
    learner_profile?: LearnerProfile | null;
  };
  return data.learner_profile ?? null;
}

export async function setOwnLearnerProfile(
  profile: LearnerProfile,
): Promise<LearnerProfile | null> {
  const res = await apiFetch(apiUrl("/api/auth/profile/learner-profile"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error("Failed to save learner profile");
  const data = (await res.json()) as {
    learner_profile?: LearnerProfile | null;
  };
  return data.learner_profile ?? null;
}

export interface ProfileInfo {
  id: string;
  username: string;
  role: AccountRole;
  created_at: string;
  disabled?: boolean;
  /** True while the account still uses an administrator-assigned password. */
  must_change_password?: boolean;
  can_change_password?: boolean;
  /** Avatar marker: "", "icon:<name>:<color>", or "img:<version>". */
  avatar?: string;
  /** A student's grade, 1 (小学一年级) to 12 (高三); null when not set or not a student. */
  grade?: number | null;
}

function extractDetail(data: unknown, fallback: string): string {
  if (typeof data === "object" && data !== null && "detail" in data) {
    const detail = (data as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
  }
  return fallback;
}

/** Change the signed-in user's own password (requires the current one). */
export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const res = await apiFetch(apiUrl("/api/auth/profile/password"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
  if (res.ok) return;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON error body: fall through to the generic message.
  }
  throw new Error(extractDetail(data, "Failed to change password"));
}

/** Fetch the signed-in user's own profile. */
export async function getProfile(): Promise<ProfileInfo> {
  const res = await apiFetch(apiUrl("/api/auth/profile"));
  if (!res.ok) throw new Error("Failed to fetch profile");
  return res.json();
}

/**
 * Persist an icon-based avatar choice ("icon:<name>:<color>") or reset to the
 * deterministic fallback (""). Uploaded-image markers are managed by
 * `uploadAvatarImage`.
 */
export async function setAvatarMarker(avatar: string): Promise<string> {
  const res = await apiFetch(apiUrl("/api/auth/profile"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ avatar }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(extractDetail(data, "Failed to update avatar"));
  }
  const data = await res.json();
  return String(data.avatar ?? avatar);
}

/** Upload an avatar image (already cropped/resized client-side). */
export async function uploadAvatarImage(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", blob, "avatar");
  const res = await apiFetch(apiUrl("/api/auth/profile/avatar"), {
    method: "PUT",
    body: form,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(extractDetail(data, "Failed to upload avatar"));
  }
  const data = await res.json();
  return String(data.avatar ?? "");
}

/** Remove the uploaded avatar image and reset the marker. */
export async function removeAvatarImage(): Promise<void> {
  const res = await apiFetch(apiUrl("/api/auth/profile/avatar"), {
    method: "DELETE",
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(extractDetail(data, "Failed to remove avatar"));
  }
}

/** Build the image URL for an "img:<version>" marker (version cache-busts). */
export function avatarImageUrl(userId: string, marker: string): string {
  const version = marker.startsWith("img:") ? marker.slice(4) : "0";
  return apiUrl(
    `/api/auth/avatar/${encodeURIComponent(userId)}?v=${encodeURIComponent(version)}`,
  );
}

/** A student sets (or, with null, clears) their own grade. */
export async function setOwnGrade(grade: number | null): Promise<void> {
  const res = await apiFetch(apiUrl("/api/auth/profile/grade"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grade }),
  });
  if (!res.ok) throw new Error("Failed to save the grade");
}

/**
 * 管理员有没有给这个学生开家长链接。只返回有没有，从不返回地址：
 * 学生知道有人在看使用情况，但那个链接只在管理员手里。
 */
export async function getOwnParentLinkActive(): Promise<boolean> {
  const res = await apiFetch(apiUrl("/api/auth/profile/parent-link"));
  if (!res.ok) throw new Error("Failed to read the parent link status");
  const data = (await res.json()) as { active?: unknown };
  return data.active === true;
}

/** AI 从学生的提问和练习里记下的一条学习情况。 */
export interface LearningNote {
  id: number;
  /** `weak_point` 薄弱点，`question_type` 常错题型。 */
  kind: string;
  subject: string;
  text: string;
  /** `improving`：后来自己做对过。 */
  status: string;
}

export interface LearningNotes {
  /** 管理员没有关掉「记忆」。关了以后不再整理，也不带进对话，记过的仍然看得到、删得掉。 */
  enabled: boolean;
  notes: LearningNote[];
}

export async function getOwnLearningNotes(): Promise<LearningNotes> {
  const res = await apiFetch(apiUrl("/api/auth/profile/learning-notes"));
  if (!res.ok) throw new Error("Failed to read the learning notes");
  return (await res.json()) as LearningNotes;
}

/** 忘掉一条；不传 `id` 就是全部忘掉。 */
export async function forgetLearningNotes(id?: number): Promise<void> {
  const path = "/api/auth/profile/learning-notes";
  const res = await apiFetch(apiUrl(id === undefined ? path : `${path}/${id}`), {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Failed to forget the learning notes");
}
