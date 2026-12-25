"use client";

import { useEffect, useId, useState } from "react";
import { Link2, Plus, Unlink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass, subPanelClass } from "@/components/settings/shared";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { unbindWechatBot, WechatApiError, type WechatBot } from "@/lib/wechat-api";
import { Button, cn } from "@/shared/ui";
import { BindPanel } from "./BindPanel";
import { formatWhen, wechatProblemText } from "./copy";
import {
  BotStatus,
  BUTTON_SIZE,
  ConnectionRow,
  HAIRLINE,
  META_TEXT,
  ROW_TEXT,
  ROW_TITLE,
  StatusLabel,
} from "./ui";
import { useBindingFlow } from "./use-binding-flow";
import { useWechatOverview } from "./use-overview";

const ERROR = "text-[12.5px] leading-relaxed text-red-600 dark:text-red-400";

/**
 * 学生账号页里的「微信」卡片：绑自己的学习机器人，也可以请家长绑一个，
 * 家长在微信里收到学习情况的简报。总开关没开、或这不是学生账号时整张卡片不出现。
 *
 * 外观沿用官方：卡片和同一页的其他卡片一样；里面的行、说明字号、状态点、按钮和
 * 二维码面板都是官方设置页、官方扫码面板的写法（见 `./ui.tsx`）。
 *
 * `onSettled`：有没有这张卡片已经知道了（或读不到），账号页等它，好把几张卡片一起放出来。
 */
export function StudentWechatCard({ onSettled }: { onSettled?: () => void } = {}) {
  const { t, i18n } = useTranslation();
  const { overview, failed, reload } = useWechatOverview();
  const settled = overview !== null || failed;
  useEffect(() => {
    if (settled) onSettled?.();
  }, [settled, onSettled]);
  const [guardianTick, setGuardianTick] = useState(false);
  const [parentLabel, setParentLabel] = useState("");
  const [removeTarget, setRemoveTarget] = useState<WechatBot | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const parentsTitleId = useId();
  const binding = useBindingFlow(async (bot) => {
    if (bot?.role === "parent") setParentLabel("");
    await reload();
  });

  if (!overview || !overview.enabled) return null;

  const studentBot = overview.bots.find((bot) => bot.role === "student") ?? null;
  const parents = overview.bots.filter((bot) => bot.role === "parent");
  const flowRole = binding.flow?.args.role ?? null;
  const starting = binding.startingArgs;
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

  const lastMessage = (bot: WechatBot) => {
    const when = formatWhen(bot.last_active_at, i18n.language);
    return when ? t("Last message {{when}}", { when }) : "";
  };

  const startFailure = (role: "student" | "parent") =>
    binding.startFailure && binding.startFailure.role === role ? (
      <p role="alert" className={cn(ERROR, "mt-3")}>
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

  /** 解除是次要操作：没有边框的文字按钮，悬停变红（官方「已关联的账号」列表也是这样）。 */
  const disconnectButton = (bot: WechatBot, alone = true) => (
    <Button
      variant="ghost"
      onClick={() => {
        setRemoveError("");
        setRemoveTarget(bot);
      }}
      icon={<Unlink aria-hidden className="h-3.5 w-3.5" />}
      // 家长可能有两位，两个按钮看起来一样：读屏软件要能分清是哪一位。
      aria-label={
        bot.role === "parent" ? t("Disconnect: {{who}}", { who: bot.label || t("Parent") }) : undefined
      }
      className={cn(
        BUTTON_SIZE,
        "hover:text-red-600 dark:hover:text-red-400",
        // 只有这一个文字按钮时，让它的字和上面的说明左对齐
        alone && "-ml-3.5 sm:ml-0 sm:-mr-3.5",
      )}
    >
      {t("Disconnect")}
    </Button>
  );

  // 判断放在变量里：下面直接用的时候类型已经收窄成非空。
  const studentActive = studentBot?.state === "active" ? studentBot : null;
  const studentPending = studentBot?.state === "pending" ? studentBot : null;
  const studentRescan = studentBot?.state === "needs_rescan" ? studentBot : null;

  return (
    <section
      className="dt-detail-in rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
      data-testid="wechat-card"
    >
      <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Study on WeChat")}</h2>
      <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
        {t("Chat with the tutor in WeChat, and let a parent see how much you study.")}
      </p>

      <div className="mt-3">
        <section className="py-4">
          <ConnectionRow
            heading
            title={t("My WeChat")}
            status={
              studentBot ? (
                <BotStatus bot={studentBot} />
              ) : (
                <StatusLabel tone="off">{t("Not connected")}</StatusLabel>
              )
            }
            actions={
              studentActive || studentPending
                ? disconnectButton((studentActive ?? studentPending) as WechatBot)
                : studentRescan && flowRole !== "student"
                  ? (
                      <>
                        <Button
                          onClick={() => connectStudent(studentRescan)}
                          loading={starting?.role === "student"}
                          disabled={binding.starting}
                          className={BUTTON_SIZE}
                        >
                          {t("Scan again")}
                        </Button>
                        {disconnectButton(studentRescan, false)}
                      </>
                    )
                  : undefined
            }
            below={
              studentPending ? (
                <div className="mt-3">
                  {studentPending.pair_code ? (
                    <p
                      className={cn(
                        subPanelClass,
                        "py-4 text-center text-4xl font-semibold tabular-nums tracking-[0.35em] text-[var(--foreground)]",
                      )}
                      data-testid="wechat-pair-code"
                    >
                      {studentPending.pair_code}
                    </p>
                  ) : (
                    <p className={ROW_TEXT}>{t("Getting the pairing number…")}</p>
                  )}
                  <p className={cn(META_TEXT, "mt-2")}>
                    {t("The number works for 10 minutes and only you can see it.")}
                  </p>
                </div>
              ) : undefined
            }
          >
            {studentActive ? (
              <div className="mt-1">
                {lastMessage(studentActive) ? <p className={META_TEXT}>{lastMessage(studentActive)}</p> : null}
                <p className={META_TEXT}>{t("In WeChat, send /帮助 to see what the bot can do.")}</p>
              </div>
            ) : null}

            {studentPending ? (
              <p className={cn(ROW_TEXT, "mt-1")}>
                {t("Last step: open the ClawBot chat in WeChat and send it this number.")}
              </p>
            ) : null}

            {studentRescan ? (
              <p role="alert" className={cn(ROW_TEXT, "mt-1")}>
                {t("The connection has expired. Scan the QR code again to continue.")}
              </p>
            ) : null}

            {/* 扫码面板出来时说明还留着，只收起勾选和按钮，下面少挪一点。 */}
            {!studentBot ? (
              <p className={cn(ROW_TEXT, "mt-1")}>
                {t("After connecting, you can ask the tutor questions right in WeChat.")}
              </p>
            ) : null}

            {!studentBot && flowRole !== "student" ? (
              <>
                {needGuardian ? (
                  <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-[var(--border)] p-3 text-[13px] leading-relaxed text-[var(--foreground)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)]">
                    <input
                      type="checkbox"
                      checked={guardianTick}
                      onChange={(event) => setGuardianTick(event.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span>
                      {t(
                        "I am 18 or older, or my parent or guardian has agreed and is with me while I connect.",
                      )}
                    </span>
                  </label>
                ) : null}
                <Button
                  onClick={() => connectStudent()}
                  disabled={binding.starting || (needGuardian && !guardianTick)}
                  loading={starting?.role === "student"}
                  icon={<Link2 aria-hidden className="h-3.5 w-3.5" />}
                  className={cn(BUTTON_SIZE, "mt-3 w-full sm:w-auto")}
                >
                  {t("Connect my WeChat")}
                </Button>
              </>
            ) : null}
          </ConnectionRow>

          {panel("student")}
          {startFailure("student")}
        </section>

        <section className={cn(HAIRLINE, "py-4")} aria-labelledby={parentsTitleId}>
          <div className="flex items-center justify-between gap-3">
            <h3 id={parentsTitleId} className={ROW_TITLE}>
              {t("My parent's WeChat")}
            </h3>
            <span className={cn(META_TEXT, "tabular-nums")}>
              {parents.length} / {overview.max_parent_bots}
            </span>
          </div>
          <p className={cn(ROW_TEXT, "mt-1")}>
            {t(
              "A parent scans with their own WeChat and has to agree there. Then the bot sends them a short report of how often you studied, how many practice questions you got right on the first try, how often you opened a full solution and how much of your plan is left. Your chats are never shared.",
            )}
          </p>

          {parents.length > 0 ? (
            <ul className="mt-3">
              {parents.map((bot) => (
                <li key={bot.id} className={cn(HAIRLINE, "py-3.5 first:border-t-0 first:pt-0")}>
                  <ConnectionRow
                    testId="wechat-parent"
                    title={bot.label || t("Parent")}
                    status={<BotStatus bot={bot} />}
                    actions={
                      <>
                        {bot.state === "needs_rescan" && flowRole !== "parent" ? (
                          <Button
                            onClick={() => connectParent(bot)}
                            loading={starting?.replaceBotId === bot.id}
                            disabled={binding.starting}
                            className={BUTTON_SIZE}
                          >
                            {t("Scan again")}
                          </Button>
                        ) : null}
                        {disconnectButton(bot, bot.state !== "needs_rescan")}
                      </>
                    }
                  >
                    {bot.state === "pending" ? (
                      <p className={cn(META_TEXT, "mt-1")}>
                        {t(
                          "Your parent now needs to say hello to the bot in WeChat, then reply 同意 (agree) when it asks.",
                        )}
                      </p>
                    ) : null}
                    {bot.state === "active" && lastMessage(bot) ? (
                      <p className={cn(META_TEXT, "mt-1")}>{lastMessage(bot)}</p>
                    ) : null}
                    {bot.state === "needs_rescan" ? (
                      <p role="alert" className={cn(ROW_TEXT, "mt-1")}>
                        {t("The connection has expired. Scan the QR code again to continue.")}
                      </p>
                    ) : null}
                  </ConnectionRow>
                </li>
              ))}
            </ul>
          ) : null}

          {panel("parent")}
          {startFailure("parent")}

          {parentRoom && flowRole !== "parent" ? (
            <form
              className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                connectParent();
              }}
            >
              <label className="block text-[12px] font-medium text-[var(--foreground)]">
                {t("Name for this parent")}
                <input
                  name="parent-label"
                  value={parentLabel}
                  onChange={(event) => setParentLabel(event.target.value)}
                  placeholder={t("For example: Mom")}
                  autoComplete="off"
                  enterKeyHint="done"
                  maxLength={12}
                  // 手机上字号不小于 16px，否则 iPhone 一点输入框页面就会被放大。
                  className={cn(inputClass, "mt-1.5 text-base sm:text-[14px]")}
                />
              </label>
              <Button
                type="submit"
                variant="secondary"
                loading={starting?.role === "parent" && !starting.replaceBotId}
                disabled={binding.starting}
                icon={<Plus aria-hidden className="h-3.5 w-3.5" />}
                className={BUTTON_SIZE}
              >
                {t("Add a parent")}
              </Button>
            </form>
          ) : null}
          {!parentRoom ? (
            <p className={cn(META_TEXT, "mt-2")}>
              {t("You can connect up to {{count}} parents.", { count: overview.max_parent_bots })}
            </p>
          ) : null}
        </section>

        <p className={cn(HAIRLINE, META_TEXT, "pt-4")}>
          {t("WeChat can change or stop this feature at any time. The website always works.")}
        </p>
      </div>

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
          <p role="alert" className="mt-2 text-destructive">
            {removeError}
          </p>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
