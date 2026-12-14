"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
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
} from "@/lib/wechat-api";
import { adminStateText, formatWhen, wechatProblemText } from "./copy";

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

  return (
    <div className="bg-[var(--background)]">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 md:mb-8">
          <div className="min-w-0">
            <h1 className="font-serif text-xl font-semibold text-[var(--foreground)]">
              {t("WeChat bots")}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
              {t(
                "Students connect their own WeChat to study there, and a parent can follow how much they study.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted-foreground)] transition-colors hover:bg-[var(--card)] hover:text-[var(--foreground)] disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            {t("Refresh")}
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400"
          >
            {error}
          </div>
        ) : null}

        {view ? (
          <>
            <section className="mb-6 flex items-start justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  {t("Allow WeChat connections")}
                </h2>
                <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
                  {t(
                    "Off by default. Read the WeChat section of the deployment guide before turning it on. Turning it off pauses every bot and keeps the connections.",
                  )}
                </p>
              </div>
              <Toggle
                checked={view.enabled}
                onChange={(next) => void toggle(next)}
                disabled={switching}
                label={t("Allow WeChat connections")}
              />
            </section>

            {view.enabled ? (
              <p
                data-testid="wechat-gateway-status"
                className={`-mt-3 mb-6 px-1 text-sm ${
                  view.gateway?.alive
                    ? "text-[var(--muted-foreground)]"
                    : "text-amber-700 dark:text-amber-400"
                }`}
              >
                {view.gateway?.alive
                  ? t("Gateway running. Bots connected: {{running}}", {
                      running: view.gateway.running,
                    })
                  : t(
                      "The gateway is not responding. Check that the server is running; it may also be restarting.",
                    )}
              </p>
            ) : null}

            {view.bots.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--muted-foreground)]">
                {t("No WeChat connections yet.")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                {/* 手机上每一行叠成一张小卡片（学生、身份、状态、最近消息、解除），不用横着拖 */}
                <table className="w-full text-left text-sm max-md:block md:min-w-[560px]">
                  <thead className="border-b border-[var(--border)] text-xs text-[var(--muted-foreground)] max-md:hidden">
                    <tr>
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
                    {view.bots.map((bot) => (
                      <tr
                        key={bot.id}
                        className="border-b border-[var(--border)]/60 last:border-b-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-3"
                        data-testid="wechat-admin-row"
                      >
                        <td className="px-4 py-3 text-[var(--foreground)] max-md:col-start-1 max-md:row-start-1 max-md:p-0 max-md:font-medium">
                          {bot.username || bot.student_id}
                        </td>
                        <td className="px-4 py-3 text-[var(--foreground)] max-md:col-start-1 max-md:row-start-2 max-md:p-0 max-md:text-xs max-md:text-[var(--muted-foreground)]">
                          {bot.role === "student" ? t("Student's bot") : t("Parent's bot")}
                          {bot.label ? (
                            <span className="text-[var(--muted-foreground)]"> · {bot.label}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-[var(--foreground)] max-md:col-span-2 max-md:row-start-3 max-md:mt-1 max-md:p-0">
                          {adminStateText(t, bot)}
                          {bot.error ? (
                            <span className="block text-xs text-[var(--muted-foreground)]">
                              {bot.error}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-[var(--muted-foreground)] max-md:col-span-2 max-md:row-start-4 max-md:p-0 max-md:text-xs">
                          <span className="md:hidden">{t("Last message")}: </span>
                          {formatWhen(bot.last_active_at, i18n.language) || t("Never")}
                        </td>
                        <td className="px-4 py-3 text-right max-md:col-start-2 max-md:row-span-2 max-md:row-start-1 max-md:p-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRemoveError("");
                              setTarget(bot);
                            }}
                            className="rounded-lg border border-[var(--border)] px-3 py-1 text-xs text-[var(--foreground)] transition-colors hover:bg-[var(--background)]"
                          >
                            {t("Disconnect")}
                          </button>
                        </td>
                      </tr>
                    ))}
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
          confirmLabel={t("Disconnect")}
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
            <p role="alert" className="mt-2 text-red-600 dark:text-red-400">
              {removeError}
            </p>
          ) : null}
        </ConfirmDialog>
      </div>
    </div>
  );
}
