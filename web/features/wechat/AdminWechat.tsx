"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, GraduationCap, MessageCircle, RefreshCw, TriangleAlert, Unlink, UsersRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Toggle } from "@/components/settings/Toggle";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  adminUnbindWechatBot,
  getWechatAdmin,
  setWechatEnabled,
  WechatApiError,
  type WechatAdminBot,
  type WechatAdminView,
  type WechatBotState,
} from "@/lib/wechat-api";
import { Button, EmptyState, InlineAlert, Skeleton, StatusChip } from "@/shared/ui";
import { BotStatusChip } from "./BotStatusChip";
import { formatWhen, wechatProblemText } from "./copy";

/** 需要人处理的排前面：要重新扫码的，其次还在等对方的，正常的放最后（同一档保持服务器给的顺序）。 */
const URGENCY: Record<WechatBotState, number> = { needs_rescan: 0, pending: 1, active: 2 };

/**
 * 管理员页：微信机器人的总开关，和每个学生名下的机器人一览。
 * 管理员不能替学生绑定（每个人只能用自己的微信扫码），只能看、停、解绑。
 */
export function AdminWechat() {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<WechatAdminView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [switching, setSwitching] = useState(false);
  const [target, setTarget] = useState<WechatAdminBot | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const alive = useRef(true);

  const fetchView = useCallback(async () => {
    try {
      const next = await getWechatAdmin();
      if (!alive.current) return;
      setView(next);
      setError("");
    } catch (cause) {
      if (alive.current) {
        setError(wechatProblemText(t, cause instanceof WechatApiError ? cause.code : "unknown"));
      }
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    alive.current = true;
    void fetchView();
    return () => {
      alive.current = false;
    };
  }, [fetchView]);

  function refresh() {
    setLoading(true);
    void fetchView();
  }

  async function toggle(next: boolean) {
    if (switching) return;
    setSwitching(true);
    setError("");
    try {
      const answer = await setWechatEnabled(next);
      setView((current) => (current ? { ...current, enabled: answer.enabled } : current));
    } catch (cause) {
      setError(wechatProblemText(t, cause instanceof WechatApiError ? cause.code : "unknown"));
    } finally {
      setSwitching(false);
    }
  }

  async function remove() {
    if (!target || removeBusy) return;
    setRemoveBusy(true);
    setRemoveError("");
    try {
      await adminUnbindWechatBot(target.id);
      setTarget(null);
      await fetchView();
    } catch (cause) {
      setRemoveError(wechatProblemText(t, cause instanceof WechatApiError ? cause.code : "unknown"));
    } finally {
      setRemoveBusy(false);
    }
  }

  const gatewayAlive = Boolean(view?.gateway?.alive);
  const rows = [...(view?.bots ?? [])].sort(
    (a, b) => (URGENCY[a.state] ?? 3) - (URGENCY[b.state] ?? 3),
  );

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 md:mb-8">
        <div className="min-w-0">
          <h1 className="font-serif text-xl font-semibold text-foreground">{t("WeChat bots")}</h1>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            {t("Students connect their own WeChat to study there, and a parent can follow how much they study.")}
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={refresh}
          loading={loading}
          icon={<RefreshCw aria-hidden className="h-4 w-4" />}
        >
          {t("Refresh")}
        </Button>
      </header>

      {error ? (
        <InlineAlert tone="danger" className="mb-4">
          {error}
        </InlineAlert>
      ) : null}

      {!view && loading ? (
        <div className="space-y-4" aria-hidden>
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
      ) : null}

      {view ? (
        <>
          <section className="mb-6 rounded-2xl border border-border bg-card shadow-sm">
            <div className="flex items-start justify-between gap-4 p-5">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">{t("Allow WeChat connections")}</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {t(
                    "Off by default. Read the WeChat section of the deployment guide before turning it on. Turning it off pauses every bot and keeps the connections.",
                  )}
                </p>
              </div>
              {/* 开关本身只有 36×20：用伪元素把可点的范围向四周放大，手机上也点得准。 */}
              <span className="mt-0.5 shrink-0 [&>button]:relative [&>button]:before:absolute [&>button]:before:-inset-3 [&>button]:before:content-['']">
                <Toggle
                  checked={view.enabled}
                  onChange={(next) => void toggle(next)}
                  disabled={switching}
                  label={t("Allow WeChat connections")}
                />
              </span>
            </div>

            {view.enabled ? (
              <div
                data-testid="wechat-gateway-status"
                className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-5 py-3 text-sm"
              >
                {gatewayAlive ? (
                  <>
                    <StatusChip tone="success" icon={<CircleCheck aria-hidden className="h-3 w-3" />}>
                      {t("Gateway running")}
                    </StatusChip>
                    <span className="text-muted-foreground">
                      {t("Bots connected: {{running}}", { running: view.gateway?.running ?? 0 })}
                    </span>
                  </>
                ) : (
                  <p className="flex items-start gap-2 leading-relaxed text-warning-foreground">
                    <TriangleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0" />
                    {t(
                      "The gateway is not responding. Check that the server is running; it may also be restarting.",
                    )}
                  </p>
                )}
              </div>
            ) : null}
          </section>

          {view.bots.length === 0 ? (
            <EmptyState
              className="rounded-2xl border border-dashed border-border"
              icon={<MessageCircle aria-hidden className="h-5 w-5" />}
              title={t("No WeChat connections yet.")}
              description={t(
                "A student connects from their own account page, and the bot shows up here.",
              )}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              {/* 手机上每一行叠成一张小卡片（学生、状态、身份、最近消息、解除），不用横着拖 */}
              <table className="w-full text-left text-sm max-md:block md:min-w-[640px]">
                <thead className="max-md:hidden">
                  <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t("Student")}
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t("Role")}
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t("Status")}
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      {t("Last message")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      {t("Actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="max-md:block">
                  {rows.map((bot) => {
                    const RoleIcon = bot.role === "student" ? GraduationCap : UsersRound;
                    const roleText = bot.role === "student" ? t("Student's bot") : t("Parent's bot");
                    const when = formatWhen(bot.last_active_at, i18n.language);
                    return (
                      <tr
                        key={bot.id}
                        className="border-b border-border last:border-b-0 md:hover:bg-muted/30 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-3.5"
                        data-testid="wechat-admin-row"
                      >
                        <td className="px-4 py-3.5 font-medium text-foreground max-md:col-start-1 max-md:row-start-1 max-md:p-0">
                          {bot.username || bot.student_id}
                        </td>
                        <td className="px-4 py-3.5 text-foreground max-md:col-span-2 max-md:row-start-2 max-md:p-0 max-md:text-xs max-md:text-muted-foreground">
                          <span className="inline-flex items-center gap-2">
                            <RoleIcon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                            {roleText}
                            {bot.label ? <span className="font-medium text-foreground">{bot.label}</span> : null}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end max-md:p-0">
                          <BotStatusChip bot={bot} />
                          {bot.error ? (
                            <span className="mt-1 block font-mono text-xs text-muted-foreground">{bot.error}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-muted-foreground max-md:col-start-1 max-md:row-start-3 max-md:p-0 max-md:text-xs">
                          {when ? (
                            <>
                              {/* 手机上没有表头，时间前面带一句「最近一条消息」；宽屏表头已经说了。 */}
                              <span className="md:hidden">{t("Last message {{when}}", { when })}</span>
                              <span className="max-md:hidden">{when}</span>
                            </>
                          ) : (
                            t("No messages yet")
                          )}
                        </td>
                        <td className="px-4 py-2 text-right max-md:col-start-2 max-md:row-start-3 max-md:p-0">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setRemoveError("");
                              setTarget(bot);
                            }}
                            icon={<Unlink aria-hidden className="h-4 w-4" />}
                            // 一页有很多行，每行都叫「断开连接」：读屏软件要能分清是谁的。
                            aria-label={t("Disconnect WeChat: {{who}}", {
                              who: [bot.username || bot.student_id, roleText, bot.label]
                                .filter(Boolean)
                                .join(" "),
                            })}
                            className="min-h-11 px-3 md:min-h-9 max-md:-mr-3"
                          >
                            {t("Disconnect WeChat")}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

      <ConfirmDialog
        open={target !== null}
        title={t("Disconnect this WeChat?")}
        tone="danger"
        confirmLabel={t("Disconnect WeChat")}
        busyLabel={t("Disconnecting…")}
        busy={removeBusy}
        onConfirm={() => void remove()}
        onCancel={() => setTarget(null)}
      >
        <p>
          {t(
            "The bot stops answering. The student can connect again at any time with a new scan.",
          )}
        </p>
        {removeError ? (
          <p role="alert" className="mt-2 text-destructive">
            {removeError}
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
