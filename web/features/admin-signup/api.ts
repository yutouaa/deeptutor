import { apiUrl, requestJson } from "@/shared/api/client";
import type { SignupMode } from "@/lib/auth";

export type { SignupMode } from "@/lib/auth";

/** 现在用这个码（或试用套餐）注册会开的套餐：服务端每次都换成模板的最新版本。 */
export interface SignupPlanRef {
  template_id: string;
  version: number;
  name?: string;
  /** 现在开不出来的原因码；空就是开得出来。 */
  problem?: string | null;
}

export interface SignupSettings {
  mode: SignupMode;
  /** 完全开放时每个新号自动开通的试用套餐；没有就是不送套餐。 */
  open_plan: SignupPlanRef | null;
  open_daily_limit: number;
}

export type InviteStatus = "active" | "revoked" | "expired" | "used_up";

export interface SignupInvite {
  /** 每四位一组，如 `ABCD-EFGH-JKMN`。 */
  code: string;
  label: string;
  created_at: string;
  expires_at: string | null;
  max_uses: number;
  used: number;
  plan: SignupPlanRef | null;
  status: InviteStatus;
  redeemed: Array<{ username: string; at: string }>;
}

export interface SignupAdminState {
  settings: SignupSettings;
  invites: SignupInvite[];
}

export interface SettingsPatch {
  mode?: SignupMode;
  open_plan?: { template_id: string; version: number };
  clear_open_plan?: boolean;
  open_daily_limit?: number;
}

export interface InviteDraft {
  label: string;
  max_uses: number;
  expires_in_days: number | null;
  plan: { template_id: string; version: number } | null;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export const fetchSignupAdmin = () =>
  requestJson<SignupAdminState>(apiUrl("/api/auth/signup/admin"), {
    cache: "no-store",
    // 撤销、删除邀请码的弹窗要等它回来才关，不能没有尽头。
    signal: AbortSignal.timeout(15000),
  });

export const saveSignupSettings = (patch: SettingsPatch) =>
  requestJson<SignupSettings>(apiUrl("/api/auth/signup/settings"), {
    method: "PUT",
    headers: JSON_HEADERS,
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(15000),
  });

export const createSignupInvite = (draft: InviteDraft) =>
  requestJson<SignupInvite>(apiUrl("/api/auth/signup/invites"), {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({
      label: draft.label,
      max_uses: draft.max_uses,
      ...(draft.expires_in_days ? { expires_in_days: draft.expires_in_days } : {}),
      ...(draft.plan ? { plan: draft.plan } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });

export const revokeSignupInvite = (code: string) =>
  requestJson<{ ok: boolean }>(apiUrl(`/api/auth/signup/invites/${encodeURIComponent(code)}/revoke`), {
    method: "POST",
    signal: AbortSignal.timeout(15000),
  });

export const deleteSignupInvite = (code: string) =>
  requestJson<{ ok: boolean }>(apiUrl(`/api/auth/signup/invites/${encodeURIComponent(code)}`), {
    method: "DELETE",
    signal: AbortSignal.timeout(15000),
  });
