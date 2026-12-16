"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Unlink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { pageActionClass } from "@/components/layout/FeaturePage";
import { SettingRow, SettingSection, SettingsPageHeader } from "@/components/settings/shared";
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
import { Button, cn, InlineAlert } from "@/shared/ui";
import { formatWhen, wechatProblemText } from "./copy";
import { SiteAddressRow } from "./SiteAddressRow";
import { BotStatus, BUTTON_SIZE, ConnectionRow, HAIRLINE, META_TEXT, ROW_TEXT, StatusLabel } from "./ui";

/** 需要人处理的排前面：要重新扫码的，其次还在等对方的，正常的放最后（同一档保持服务器给的顺序）。 */
const URGENCY: Record<WechatBotState, number> = { needs_rescan: 0, pending: 1, active: 2 };

/**
 * 管理员页：微信机器人的总开关，和每个学生名下的机器人一览。
 * 管理员不能替学生绑定（每个人只能用自己的微信扫码），只能看、停、解绑。
 *
 * 外观照官方设置页：页头、区块、行都用官方设置页的同一批组件（`SettingsPageHeader`、
 * `SettingSection`、`SettingRow`、`Toggle`），状态用官方的状态点，字体不另行指定。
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
    <div className="max-w-3xl">
      <SettingsPageHeader
        title={t("WeChat bots")}
        description={t(
          "Students connect their own WeChat to study there, and a parent can follow how much they study.",
        )}
        actions={
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            aria-busy={loading || undefined}
            className={pageActionClass("secondary")}
          >
            {loading ? (
              <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw aria-hidden className="h-3.5 w-3.5" />
            )}
            {t("Refresh")}
          </button>
        }
      />

      {error ? (
        <InlineAlert tone="danger" className="mb-4">
          {error}
        </InlineAlert>
      ) : null}

      {!view && loading ? (
        <p className="flex items-center gap-2 text-[12.5px] text-[var(--muted-foreground)]">
          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
          {t("Loading…")}
        </p>
      ) : null}

      {view ? (
        <>
          <SettingSection title={t("Master switch")}>
            <SettingRow
              title={t("Allow WeChat connections")}
              description={t(
                "Off by default. Read the WeChat section of the deployment guide before turning it on. Turning it off pauses every bot and keeps the connections.",
              )}
              control={
                // 开关本身只有 36×20：用伪元素把可点的范围向四周放大，手机上也点得准。
                <span className="inline-flex [&>button]:relative [&>button]:before:absolute [&>button]:before:-inset-3 [&>button]:before:content-['']">
                  <Toggle checked={view.enabled} onChange={(next) => void toggle(next)} disabled={switching} />
                </span>
              }
            />

            {view.enabled ? (
              <div
                data-testid="wechat-gateway-status"
                className={cn(HAIRLINE, "flex flex-wrap items-center gap-x-3 gap-y-1 py-3.5")}
              >
                {gatewayAlive ? (
                  <>
                    <StatusLabel tone="ok">{t("Gateway running")}</StatusLabel>
                    <span className={META_TEXT}>
                      {t("Bots connected: {{running}}", { running: view.gateway?.running ?? 0 })}
                    </span>
                  </>
                ) : (
                  <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-amber-700 dark:text-amber-400">
                    <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-400" />
                    {t(
                      "The gateway is not responding. Check that the server is running; it may also be restarting.",
                    )}
                  </p>
                )}
              </div>
            ) : null}
          </SettingSection>

          <SettingSection title={t("Parent links")}>
            <SiteAddressRow
              view={view}
              onSaved={(next) => setView((current) => (current ? { ...current, ...next } : current))}
            />
          </SettingSection>

          <SettingSection title={t("Connections")}>
            {rows.length === 0 ? (
              <div className="pb-4 pt-2">
                <p className="text-[13px] font-medium text-[var(--foreground)]">{t("No WeChat connections yet.")}</p>
                <p className={cn(ROW_TEXT, "mt-1")}>
                  {t("A student connects from their own account page, and the bot shows up here.")}
                </p>
              </div>
            ) : (
              <ul>
                {rows.map((bot) => {
                  const roleText = bot.role === "student" ? t("Student's bot") : t("Parent's bot");
                  const who = bot.username || bot.student_id;
                  const when = formatWhen(bot.last_active_at, i18n.language);
                  return (
                    <li key={bot.id} className={cn(HAIRLINE, "py-3.5 first:border-t-0 first:pt-0")}>
                      <ConnectionRow
                        testId="wechat-admin-row"
                        title={who}
                        status={<BotStatus bot={bot} />}
                        actions={
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setRemoveError("");
                              setTarget(bot);
                            }}
                            icon={<Unlink aria-hidden className="h-3.5 w-3.5" />}
                            // 一页有很多行，每行都叫「解除关联」：读屏软件要能分清是谁的。
                            aria-label={t("Disconnect: {{who}}", {
                              who: [who, roleText, bot.label].filter(Boolean).join(" "),
                            })}
                            className={cn(
                              BUTTON_SIZE,
                              "-ml-3.5 hover:text-red-600 sm:ml-0 sm:-mr-3.5 dark:hover:text-red-400",
                            )}
                          >
                            {t("Disconnect")}
                          </Button>
                        }
                      >
                        <p className={cn(ROW_TEXT, "mt-1")}>
                          {roleText}
                          {bot.label ? <span className="text-[var(--foreground)]"> {bot.label}</span> : null}
                        </p>
                        <p className={META_TEXT}>
                          {when ? t("Last message {{when}}", { when }) : t("No messages yet")}
                        </p>
                        {bot.error ? <p className={META_TEXT}>{t("Last problem: {{error}}", { error: bot.error })}</p> : null}
                      </ConnectionRow>
                    </li>
                  );
                })}
              </ul>
            )}
          </SettingSection>
        </>
      ) : null}

      <ConfirmDialog
        open={target !== null}
        title={t("Disconnect this WeChat?")}
        tone="danger"
        confirmLabel={t("Disconnect")}
        busyLabel={t("Disconnecting…")}
        busy={removeBusy}
        onConfirm={() => void remove()}
        onCancel={() => setTarget(null)}
      >
        <p>
          {t("The bot stops answering. The student can connect again at any time with a new scan.")}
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
