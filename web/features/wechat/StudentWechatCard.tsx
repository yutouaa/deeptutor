"use client";

import { useId, useState, type ReactNode } from "react";
import { GraduationCap, MessageCircle, Plus, TriangleAlert, Unlink, UsersRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/components/settings/shared";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { unbindWechatBot, WechatApiError, type WechatBot } from "@/lib/wechat-api";
import { Button, cn, Field, StatusChip } from "@/shared/ui";
import { BindPanel } from "./BindPanel";
import { BotStatusChip } from "./BotStatusChip";
import { formatWhen, wechatProblemText } from "./copy";
import { useBindingFlow } from "./use-binding-flow";
import { useWechatOverview } from "./use-overview";

/** 手机上按钮不低于 44px，桌面回到应用的标准高度。 */
const TOUCH = "min-h-11 sm:min-h-10";

/**
 * 一个连接的一行：左边小图标，右边是名字、状态标签和说明。
 * 按钮手机上放在说明下面，宽屏上放在这一行的右边。
 * 学生自己的和每位家长的都用它，所以三处长得一样。
 */
function ConnectionRow({
  icon,
  title,
  heading = false,
  chip,
  actions,
  quietActions = false,
  testId,
  children,
}: {
  icon: ReactNode;
  title: string;
  /** 学生自己那一行的名字是小节标题，家长的只是名字。 */
  heading?: boolean;
  chip?: ReactNode;
  actions?: ReactNode;
  /** 按钮只有无边框的文字按钮时，手机上让它多往下靠一点，省掉透明点击区的空白。 */
  quietActions?: boolean;
  testId?: string;
  children?: ReactNode;
}) {
  const Title = heading ? "h3" : "p";
  return (
    <div className="flex gap-3" data-testid={testId}>
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground"
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          {/* 状态标签会在后台刷新时变（等待配对 → 已连接），所以设成礼貌播报。 */}
          <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
            <Title className="text-sm font-medium text-foreground">{title}</Title>
            {chip}
          </div>
          {children}
        </div>
        {actions ? (
          <div
            className={cn(
              "mt-1 flex shrink-0 flex-wrap items-center gap-2 sm:mt-0",
              quietActions && "-mb-2 sm:mb-0",
            )}
          >
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const META = "text-pretty text-xs leading-5 text-muted-foreground";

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
  const parentsTitleId = useId();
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

  const lastMessage = (bot: WechatBot) => {
    const when = formatWhen(bot.last_active_at, i18n.language);
    return when ? t("Last message {{when}}", { when }) : "";
  };

  const startFailure = (role: "student" | "parent") =>
    binding.startFailure && binding.startFailure.role === role ? (
      <p role="alert" className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-destructive">
        <TriangleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0" />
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

  /** 解除是次要操作：没有边框的文字按钮；单独一个时让文字和上面的说明左对齐。 */
  const disconnectButton = (bot: WechatBot, alone = true) => (
    <Button
      variant="ghost"
      onClick={() => {
        setRemoveError("");
        setRemoveTarget(bot);
      }}
      icon={<Unlink aria-hidden className="h-4 w-4" />}
      // 家长可能有两位，两个按钮看起来一样：读屏软件要能分清是哪一位。
      aria-label={
        bot.role === "parent"
          ? t("Disconnect WeChat: {{who}}", { who: bot.label || t("Parent") })
          : undefined
      }
      className={cn(TOUCH, "px-3", alone && "-ml-3 sm:ml-0 sm:-mr-3")}
    >
      {t("Disconnect WeChat")}
    </Button>
  );

  return (
    <section
      className="rounded-2xl border border-border bg-card p-5 shadow-sm"
      data-testid="wechat-card"
    >
      <header className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-surface text-success"
        >
          <MessageCircle className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t("Study on WeChat")}</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            {t("Chat with the tutor in WeChat, and let a parent see how much you study.")}
          </p>
        </div>
      </header>

      <div className="mt-4 divide-y divide-border border-t border-border">
        <section className="py-4">
          <ConnectionRow
            heading
            icon={<GraduationCap aria-hidden className="h-4 w-4" />}
            title={t("My WeChat")}
            chip={
              studentBot ? (
                <BotStatusChip bot={studentBot} />
              ) : (
                <StatusChip tone="neutral">{t("Not connected")}</StatusChip>
              )
            }
            quietActions={studentBot?.state === "active" || studentBot?.state === "pending"}
            actions={
              studentBot?.state === "active" || studentBot?.state === "pending"
                ? disconnectButton(studentBot)
                : studentBot?.state === "needs_rescan" && flowRole !== "student"
                  ? (
                      <>
                        <Button
                          onClick={() => connectStudent(studentBot)}
                          loading={binding.starting}
                          className={TOUCH}
                        >
                          {t("Scan again")}
                        </Button>
                        {disconnectButton(studentBot, false)}
                      </>
                    )
                  : undefined
            }
          >
            {studentBot?.state === "active" ? (
              <>
                {lastMessage(studentBot) ? <p className={META}>{lastMessage(studentBot)}</p> : null}
                <p className={META}>{t("In WeChat, send /帮助 to see what the bot can do.")}</p>
              </>
            ) : null}

            {studentBot?.state === "pending" ? (
              <>
                <p className="text-sm leading-relaxed text-foreground">
                  {t("Last step: open the ClawBot chat in WeChat and send it this number.")}
                </p>
                {studentBot.pair_code ? (
                  <p
                    className="my-3 rounded-2xl border border-primary/25 bg-primary/10 py-4 text-center text-4xl font-semibold tabular-nums tracking-[0.35em] text-foreground"
                    data-testid="wechat-pair-code"
                  >
                    {studentBot.pair_code}
                  </p>
                ) : (
                  <p className="my-3 text-sm text-muted-foreground">{t("Getting the pairing number…")}</p>
                )}
                <p className={META}>{t("The number works for 10 minutes and only you can see it.")}</p>
              </>
            ) : null}

            {studentBot?.state === "needs_rescan" ? (
              <p role="alert" className="text-sm leading-relaxed text-warning-foreground">
                {t("The connection has expired. Scan the QR code again to continue.")}
              </p>
            ) : null}

            {!studentBot && flowRole !== "student" ? (
              <>
                <p className={META}>{t("After connecting, you can ask the tutor questions right in WeChat.")}</p>
                {needGuardian ? (
                  <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/40 p-3 text-sm leading-relaxed text-foreground">
                    <input
                      type="checkbox"
                      checked={guardianTick}
                      onChange={(event) => setGuardianTick(event.target.checked)}
                      className="mt-1 h-4 w-4 shrink-0 accent-primary"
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
                  disabled={needGuardian && !guardianTick}
                  loading={binding.starting && flowRole === null}
                  className={cn(TOUCH, "mt-3 w-full sm:w-auto")}
                >
                  {t("Connect my WeChat")}
                </Button>
              </>
            ) : null}
          </ConnectionRow>

          {panel("student")}
          {startFailure("student")}
        </section>

        <section className="py-4" aria-labelledby={parentsTitleId}>
          <div className="flex items-center justify-between gap-3">
            <h3 id={parentsTitleId} className="text-sm font-medium text-foreground">
              {t("My parent's WeChat")}
            </h3>
            <span className={cn(META, "tabular-nums")}>
              {parents.length} / {overview.max_parent_bots}
            </span>
          </div>
          <p className={cn(META, "mt-1")}>
            {t(
              "A parent scans with their own WeChat and has to agree there. Then the bot sends them a short report of how often you studied and how much of your plan is left. Your chats are never shared.",
            )}
          </p>

          {parents.length > 0 ? (
            <ul className="mt-4 divide-y divide-border">
              {parents.map((bot) => (
                <li key={bot.id} className="py-4 first:pt-0 last:pb-0">
                  <ConnectionRow
                    testId="wechat-parent"
                    icon={<UsersRound aria-hidden className="h-4 w-4" />}
                    title={bot.label || t("Parent")}
                    chip={<BotStatusChip bot={bot} />}
                    quietActions={bot.state !== "needs_rescan"}
                    actions={
                      <>
                        {bot.state === "needs_rescan" && flowRole !== "parent" ? (
                          <Button
                            onClick={() => connectParent(bot)}
                            disabled={binding.starting}
                            className={TOUCH}
                          >
                            {t("Scan again")}
                          </Button>
                        ) : null}
                        {disconnectButton(bot, bot.state !== "needs_rescan")}
                      </>
                    }
                  >
                    {bot.state === "pending" ? (
                      <p className={META}>
                        {t(
                          "Your parent now needs to say hello to the bot in WeChat, then reply 同意 (agree) when it asks.",
                        )}
                      </p>
                    ) : null}
                    {bot.state === "active" && lastMessage(bot) ? (
                      <p className={META}>{lastMessage(bot)}</p>
                    ) : null}
                    {bot.state === "needs_rescan" ? (
                      <p role="alert" className="text-xs leading-5 text-warning-foreground">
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
              <Field label={t("Name for this parent")}>
                <input
                  name="parent-label"
                  value={parentLabel}
                  onChange={(event) => setParentLabel(event.target.value)}
                  placeholder={t("For example: Mom")}
                  autoComplete="off"
                  enterKeyHint="done"
                  maxLength={12}
                  // 手机上字号不小于 16px，否则 iPhone 一点输入框页面就会被放大。
                  className={cn(inputClass, "text-base sm:text-[14px]")}
                />
              </Field>
              <Button
                type="submit"
                variant="secondary"
                loading={binding.starting}
                icon={<Plus aria-hidden className="h-4 w-4" />}
                className={TOUCH}
              >
                {t("Add a parent")}
              </Button>
            </form>
          ) : null}
          {!parentRoom ? (
            <p className={cn(META, "mt-4")}>
              {t("You can connect up to {{count}} parents.", { count: overview.max_parent_bots })}
            </p>
          ) : null}
        </section>

        <p className={cn(META, "pt-4")}>
          {t("WeChat can change or stop this feature at any time. The website always works.")}
        </p>
      </div>

      <ConfirmDialog
        open={removeTarget !== null}
        title={t("Disconnect this WeChat?")}
        tone="danger"
        confirmLabel={t("Disconnect WeChat")}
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
