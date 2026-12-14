"use client";

import { useId, useState, type ReactNode } from "react";
import { Link2, Plus, Unlink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass, subPanelClass } from "@/components/settings/shared";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { unbindWechatBot, WechatApiError, type WechatBot } from "@/lib/wechat-api";
import { Button, cn } from "@/shared/ui";
import { BindPanel } from "./BindPanel";
import { formatWhen, wechatProblemText } from "./copy";
import { BotStatus, BUTTON_SIZE, HAIRLINE, META_TEXT, ROW_TEXT, ROW_TITLE, StatusLabel } from "./ui";
import { useBindingFlow } from "./use-binding-flow";
import { useWechatOverview } from "./use-overview";

const ERROR = "text-[12.5px] leading-relaxed text-red-600 dark:text-red-400";
const WARN = "text-[12.5px] leading-relaxed text-amber-700 dark:text-amber-400";

/**
 * 一个连接的一行：名字和状态在左，按钮在右（手机上按钮放在下面）。
 * 学生自己的和每位家长的都用它，所以长得一样。骨架照官方设置页的 `SettingRow`。
 */
function ConnectionRow({
  title,
  heading = false,
  status,
  actions,
  testId,
  children,
}: {
  title: string;
  /** 学生自己那一行的名字是小节标题，家长的只是名字。 */
  heading?: boolean;
  status?: ReactNode;
  actions?: ReactNode;
  testId?: string;
  children?: ReactNode;
}) {
  const Title = heading ? "h3" : "p";
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6" data-testid={testId}>
      <div className="min-w-0 flex-1">
        {/* 状态会在后台刷新时变（等待配对 → 已连接），所以设成礼貌播报。 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-live="polite">
          <Title className={ROW_TITLE}>{title}</Title>
          {status}
        </div>
        {children}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/**
 * 学生账号页里的「微信」卡片：绑自己的学习机器人，也可以请家长绑一个，
 * 家长在微信里收到学习情况的简报。总开关没开、或这不是学生账号时整张卡片不出现。
 *
 * 外观沿用官方：卡片和同一页的其他卡片一样；里面的行、说明字号、状态点、按钮和
 * 二维码面板都是官方设置页、官方扫码面板的写法（见 `./ui.tsx`）。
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
      className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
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
                        <Button onClick={() => connectStudent(studentRescan)} loading={binding.starting} className={BUTTON_SIZE}>
                          {t("Scan again")}
                        </Button>
                        {disconnectButton(studentRescan, false)}
                      </>
                    )
                  : undefined
            }
          >
            {studentActive ? (
              <div className="mt-1">
                {lastMessage(studentActive) ? <p className={META_TEXT}>{lastMessage(studentActive)}</p> : null}
                <p className={META_TEXT}>{t("In WeChat, send /帮助 to see what the bot can do.")}</p>
              </div>
            ) : null}

            {studentPending ? (
              <>
                <p className={cn(ROW_TEXT, "mt-1")}>
                  {t("Last step: open the ClawBot chat in WeChat and send it this number.")}
                </p>
                {studentPending.pair_code ? (
                  <p
                    className={cn(
                      subPanelClass,
                      "my-3 py-4 text-center text-4xl font-semibold tabular-nums tracking-[0.35em] text-[var(--foreground)]",
                    )}
                    data-testid="wechat-pair-code"
                  >
                    {studentPending.pair_code}
                  </p>
                ) : (
                  <p className={cn(ROW_TEXT, "my-3")}>{t("Getting the pairing number…")}</p>
                )}
                <p className={META_TEXT}>{t("The number works for 10 minutes and only you can see it.")}</p>
              </>
            ) : null}

            {studentRescan ? (
              <p role="alert" className={cn(WARN, "mt-1")}>
                {t("The connection has expired. Scan the QR code again to continue.")}
              </p>
            ) : null}

            {!studentBot && flowRole !== "student" ? (
              <>
                <p className={cn(ROW_TEXT, "mt-1")}>
                  {t("After connecting, you can ask the tutor questions right in WeChat.")}
                </p>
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
                  disabled={needGuardian && !guardianTick}
                  loading={binding.starting && flowRole === null}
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
              "A parent scans with their own WeChat and has to agree there. Then the bot sends them a short report of how often you studied and how much of your plan is left. Your chats are never shared.",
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
                          <Button onClick={() => connectParent(bot)} disabled={binding.starting} className={BUTTON_SIZE}>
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
                      <p role="alert" className={cn(WARN, "mt-1")}>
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
                loading={binding.starting}
                icon={<Plus aria-hidden className="h-3.5 w-3.5" />}
                className={BUTTON_SIZE}
              >
                {t("Add a parent")}
              </Button>
            </form>
          ) : null}
          {!parentRoom ? (
            <p className={cn(META_TEXT, "mt-4")}>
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
