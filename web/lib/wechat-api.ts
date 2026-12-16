import { apiFetch, apiUrl } from "@/lib/api";

/** 微信机器人的网页接口（学生账号页和管理员页共用）。 */

export type WechatRole = "student" | "parent";
export type WechatBotState = "pending" | "active" | "needs_rescan";

export interface WechatBot {
  id: string;
  role: WechatRole;
  label: string;
  state: WechatBotState;
  bound_at: string | null;
  activated_at: string | null;
  last_active_at: string | null;
  consent_at: string | null;
  /** 稳定的短码（如 `session_expired`），空串表示没有问题。 */
  error: string;
  /** 家长机器人汇报到哪一档：1 用量，2 加话题。 */
  tier: number;
  /** 学生机器人等绑定码时才有。 */
  pair_code?: string;
  pair_expires_at?: string | null;
}

export interface WechatOverview {
  enabled: boolean;
  bots: WechatBot[];
  max_parent_bots: number;
  /** 绑学生机器人前要不要先勾选监护人确认（已有同意过的家长就不用）。 */
  guardian_confirmation_needed: boolean;
}

export interface WechatBeginResult {
  session_id: string;
  role: WechatRole;
  qr_url: string;
  /** 服务器画好的二维码（内联 SVG）；空串时页面显示链接。 */
  qr_svg: string;
  expires_at: string;
  pair_code: string;
}

export type WechatBindStatus =
  | "waiting"
  | "scanned"
  | "need_verifycode"
  | "connected"
  | "expired"
  | "blocked"
  | "already_bound"
  | "gone"
  | "failed";

export interface WechatBindPoll {
  status: WechatBindStatus;
  error?: string;
  bot?: WechatBot;
}

export interface WechatAdminBot extends WechatBot {
  student_id: string;
  username: string;
}

/** 网关（后台里收发微信消息的那一个服务）最近有没有动静。 */
export interface WechatGatewayStatus {
  alive: boolean;
  /** 现在连着几个机器人。 */
  running: number;
  /** 上一次动静是几秒前；从来没有就是 null。 */
  seen_ago_s: number | null;
}

/** 站点地址：管理员填的那一份，加上真正在用的那一份（管理员没填时可能来自部署环境）。 */
export interface WechatPublicUrlState {
  public_url: string;
  effective_public_url: string;
  /** ``setting``：管理员填的；``env``：部署环境给的；空串：都没有。 */
  public_url_source: "setting" | "env" | "";
}

export interface WechatAdminView extends WechatPublicUrlState {
  enabled: boolean;
  bots: WechatAdminBot[];
  gateway?: WechatGatewayStatus;
}

/** 接口拒绝时抛出：``code`` 是服务端的稳定短码，界面按它写说法。 */
export class WechatApiError extends Error {
  readonly code: string;
  readonly status: number;
  /** 微信那边的错误码（只有 `wechat_unreachable` 时有）。 */
  readonly detailError: string;

  constructor(code: string, status: number, detailError = "") {
    super(code);
    this.name = "WechatApiError";
    this.code = code;
    this.status = status;
    this.detailError = detailError;
  }
}

async function failure(response: Response): Promise<WechatApiError> {
  let code = "";
  let detailError = "";
  try {
    const body = (await response.json()) as { detail?: unknown };
    const detail = body.detail;
    if (detail && typeof detail === "object") {
      const record = detail as Record<string, unknown>;
      if (typeof record.code === "string") code = record.code;
      if (typeof record.error === "string") detailError = record.error;
    }
  } catch {
    // 不是 JSON（比如反向代理的错误页）：只留状态码
  }
  return new WechatApiError(code || `http_${response.status}`, response.status, detailError);
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await apiFetch(apiUrl(path), init);
  } catch {
    throw new WechatApiError("network", 0);
  }
  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

export function getWechatOverview(): Promise<WechatOverview> {
  return call<WechatOverview>("/api/wechat/me");
}

export function beginWechatBinding(args: {
  role: WechatRole;
  label?: string;
  replaceBotId?: string;
  guardianConfirmed?: boolean;
}): Promise<WechatBeginResult> {
  return call<WechatBeginResult>(
    "/api/wechat/bind",
    jsonInit("POST", {
      role: args.role,
      label: args.label ?? "",
      replace_bot_id: args.replaceBotId ?? "",
      guardian_confirmed: Boolean(args.guardianConfirmed),
    }),
  );
}

export function pollWechatBinding(sessionId: string): Promise<WechatBindPoll> {
  return call<WechatBindPoll>(`/api/wechat/bind/${encodeURIComponent(sessionId)}`);
}

export function sendWechatVerifyCode(sessionId: string, code: string): Promise<{ ok: boolean }> {
  return call<{ ok: boolean }>(
    `/api/wechat/bind/${encodeURIComponent(sessionId)}/verify`,
    jsonInit("POST", { code }),
  );
}

export function cancelWechatBinding(sessionId: string): Promise<{ ok: boolean }> {
  return call<{ ok: boolean }>(
    `/api/wechat/bind/${encodeURIComponent(sessionId)}`,
    jsonInit("DELETE"),
  );
}

export function unbindWechatBot(botId: string): Promise<{ ok: boolean }> {
  return call<{ ok: boolean }>(`/api/wechat/bots/${encodeURIComponent(botId)}`, jsonInit("DELETE"));
}

export function getWechatAdmin(): Promise<WechatAdminView> {
  return call<WechatAdminView>("/api/wechat/admin");
}

export function setWechatEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
  return call<{ enabled: boolean }>("/api/wechat/admin/enabled", jsonInit("PUT", { enabled }));
}

export function setWechatPublicUrl(url: string): Promise<WechatPublicUrlState> {
  return call<WechatPublicUrlState>("/api/wechat/admin/public-url", jsonInit("PUT", { url }));
}

export function adminUnbindWechatBot(botId: string): Promise<{ ok: boolean }> {
  return call<{ ok: boolean }>(
    `/api/wechat/admin/bots/${encodeURIComponent(botId)}`,
    jsonInit("DELETE"),
  );
}
