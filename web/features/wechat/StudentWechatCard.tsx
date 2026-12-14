"use client";

import { useState } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { unbindWechatBot, WechatApiError, type WechatBot } from "@/lib/wechat-api";
import { BindPanel } from "./BindPanel";
import { formatWhen, wechatProblemText } from "./copy";
import { useBindingFlow } from "./use-binding-flow";
import { useWechatOverview } from "./use-overview";

const INPUT_CLASS =
  "w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]";
const PRIMARY_BUTTON =
  "inline-flex items-center gap-1.5 rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const QUIET_BUTTON =
  "rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--background)]/60 disabled:opacity-50";

function lastActive(bot: WechatBot, language: string | undefined): string {
  return formatWhen(bot.last_active_at, language);
}

/**
 * 学生账号页里的「微信」卡片：绑自己的学习机器人，也可以请家长绑一个，
 * 家长在微信里收到学习情况的简报。总开关没开、或这不是学生账号时整张卡片不出现。
 */
export function StudentWechatCard() {
  const { t, i18n } = useTranslation();
  const { overview, reload } = useWechatOverview();
  const [guardianTick, setGuardianTick] = useState(false);
  const [parentLabel, setParentLabel] = useState("");
  const [removeTarget, setRemoveTarget] = useState<WechatBot | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const binding = useBindingFlow(async (bot) => {
    if (bot?.role === "parent") setParentLabel("");
    await reload();
  });

  if (!overview || !overview.enabled) return null;

  const studentBot = overview.bots.find((bot) => bot.role === "student") ?? null;
  const parents = overview.bots.filter((bot) => bot.role === "parent");
  const flowRole = binding.flow?.args.role ?? null;
  const needGuardian = overview.guardian_confirmation_needed;
  const parentRoom = parents.length < overview.max_parent_bots;

  async function remove() {
    if (!removeTarget || removeBusy) return;
    setRemoveBusy(true);
    setRemoveError("");
    try {
      await unbindWechatBot(removeTarget.id);
      setRemoveTarget(null);
      await reload();
    } catch (error) {
      setRemoveError(wechatProblemText(t, error instanceof WechatApiError ? error.code : "unknown"));
    } finally {
      setRemoveBusy(false);
    }
  }

  function connectStudent(bot?: WechatBot) {
    void binding.start({
      role: "student",
      replaceBotId: bot?.id,
      guardianConfirmed: guardianTick,
    });
  }

  function connectParent(bot?: WechatBot) {
    void binding.start({
      role: "parent",
      label: bot ? bot.label : parentLabel.trim(),
      replaceBotId: bot?.id,
    });
  }

  const startFailure = (role: "student" | "parent") =>
    binding.startFailure && binding.startFailure.role === role ? (
      <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
        {wechatProblemText(t, binding.startFailure.code)}
      </p>
    ) : null;

  const panel = (role: "student" | "parent") =>
    binding.flow && flowRole === role ? (
      <BindPanel
        flow={binding.flow}
        codeProblem={binding.codeProblem}
        busy={binding.starting}
        onSubmitCode={binding.submitCode}
        onRetry={binding.retry}
        onCancel={binding.cancel}
      />
    ) : null;

  const disconnectButton = (bot: WechatBot) => (
    <button
      type="button"
      onClick={() => {
        setRemoveError("");
        setRemoveTarget(bot);
      }}
      className={QUIET_BUTTON}
    >
      {t("Disconnect")}
    </button>
  );

  return (
    <section
      className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
      data-testid="wechat-card"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
        <MessageCircle size={15} aria-hidden />
        {t("Study on WeChat")}
      </h2>
      <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
        {t("Chat with the tutor in WeChat, and let a parent see how much you study.")}
      </p>

      <div className="mt-4 border-t border-[var(--border)]/70 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
          {t("My WeChat")}
        </h3>

        {studentBot?.state === "active" ? (
          <div className="mt-2 space-y-2">
            <p className="text-sm text-[var(--foreground)]">
              {t("Connected")}
              {lastActive(studentBot, i18n.language)
                ? ` · ${t("Last message {{when}}", { when: lastActive(studentBot, i18n.language) })}`
                : ""}
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">
              {t("In WeChat, send /帮助 to see what the bot can do.")}
            </p>
            {disconnectButton(studentBot)}
          </div>
        ) : null}

        {studentBot?.state === "pending" ? (
          <div className="mt-2 space-y-2">
            <p className="text-sm text-[var(--foreground)]">
              {t("Last step: open the ClawBot chat in WeChat and send it this number.")}
            </p>
            {studentBot.pair_code ? (
              <p
                className="text-3xl font-semibold tabular-nums tracking-[0.3em] text-[var(--foreground)]"
                data-testid="wechat-pair-code"
              >
                {studentBot.pair_code}
              </p>
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">
                {t("Waiting for the pairing number")}
              </p>
            )}
            <p className="text-xs text-[var(--muted-foreground)]">
              {t("The number works for 10 minutes and only you can see it.")}
            </p>
            {disconnectButton(studentBot)}
          </div>
        ) : null}

        {studentBot?.state === "needs_rescan" ? (
          <div className="mt-2 space-y-2">
            <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">
              {t("The connection has expired. Scan the QR code again to continue.")}
            </p>
            {flowRole !== "student" ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => connectStudent(studentBot)}
                  disabled={binding.starting}
                  className={PRIMARY_BUTTON}
                >
                  {binding.starting ? <Loader2 size={13} className="animate-spin" aria-hidden /> : null}
                  {t("Scan again")}
                </button>
                {disconnectButton(studentBot)}
              </div>
            ) : null}
          </div>
        ) : null}

        {!studentBot && flowRole !== "student" ? (
          <div className="mt-2 space-y-3">
            {needGuardian ? (
              <label className="flex items-start gap-2 text-sm text-[var(--foreground)]">
                <input
                  type="checkbox"
                  checked={guardianTick}
                  onChange={(event) => setGuardianTick(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <span>
                  {t(
                    "I am 18 or older, or my parent or guardian has agreed and is with me while I connect.",
                  )}
                </span>
              </label>
            ) : null}
            <button
              type="button"
              onClick={() => connectStudent()}
              disabled={binding.starting || (needGuardian && !guardianTick)}
              className={PRIMARY_BUTTON}
            >
              {binding.starting && flowRole === null ? (
                <Loader2 size={13} className="animate-spin" aria-hidden />
              ) : null}
              {t("Connect my WeChat")}
            </button>
          </div>
        ) : null}

        {panel("student")}
        {startFailure("student")}
      </div>

      <div className="mt-4 border-t border-[var(--border)]/70 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
          {t("My parent's WeChat")}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
          {t(
            "A parent scans with their own WeChat and has to agree there. Then the bot sends them a short report of how often you studied and how much of your plan is left. Your chats are never shared.",
          )}
        </p>

        {parents.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {parents.map((bot) => (
              <li
                key={bot.id}
                className="rounded-xl border border-[var(--border)]/70 p-3"
                data-testid="wechat-parent"
              >
                <p className="text-sm font-medium text-[var(--foreground)]">
                  {bot.label || t("Parent")}
                </p>
                {bot.state === "pending" ? (
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {t(
                      "Your parent now needs to say hello to the bot in WeChat, then reply 同意 (agree) when it asks.",
                    )}
                  </p>
                ) : null}
                {bot.state === "active" ? (
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {t("Connected")}
                    {lastActive(bot, i18n.language)
                      ? ` · ${t("Last message {{when}}", { when: lastActive(bot, i18n.language) })}`
                      : ""}
                  </p>
                ) : null}
                {bot.state === "needs_rescan" ? (
                  <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                    {t("The connection has expired. Scan the QR code again to continue.")}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  {bot.state === "needs_rescan" && flowRole !== "parent" ? (
                    <button
                      type="button"
                      onClick={() => connectParent(bot)}
                      disabled={binding.starting}
                      className={PRIMARY_BUTTON}
                    >
                      {t("Scan again")}
                    </button>
                  ) : null}
                  {disconnectButton(bot)}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {panel("parent")}
        {startFailure("parent")}

        {parentRoom && flowRole !== "parent" ? (
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              connectParent();
            }}
          >
            <input
              value={parentLabel}
              onChange={(event) => setParentLabel(event.target.value)}
              aria-label={t("Name for this parent")}
              placeholder={t("For example: Mom")}
              maxLength={12}
              className={`${INPUT_CLASS} min-w-0 flex-1`}
            />
            <button type="submit" disabled={binding.starting} className={QUIET_BUTTON}>
              {t("Add a parent")}
            </button>
          </form>
        ) : null}
        {!parentRoom ? (
          <p className="mt-3 text-xs text-[var(--muted-foreground)]">
            {t("You can connect up to {{count}} parents.", { count: overview.max_parent_bots })}
          </p>
        ) : null}
      </div>

      <p className="mt-4 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
        {t("WeChat can change or stop this feature at any time. The website always works.")}
      </p>

      <ConfirmDialog
        open={removeTarget !== null}
        title={t("Disconnect this WeChat?")}
        tone="danger"
        confirmLabel={t("Disconnect")}
        busyLabel={t("Disconnecting…")}
        busy={removeBusy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoveTarget(null)}
      >
        <p>
          {removeTarget?.role === "parent"
            ? t(
                "The bot stops sending reports to this parent. They can connect again at any time with a new scan. WeChat may still list it until they remove it there.",
              )
            : t(
                "The bot stops answering. You can connect again at any time. WeChat may still list it until you remove it there.",
              )}
        </p>
        {removeError ? (
          <p role="alert" className="mt-2 text-red-600 dark:text-red-400">
            {removeError}
          </p>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
