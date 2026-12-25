"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass, subPanelClass } from "@/components/settings/shared";
import { Button, cn } from "@/shared/ui";
import { safeQrSvg, wechatProblemText } from "./copy";
import { BUTTON_SIZE, META_TEXT } from "./ui";
import type { BindingFlow } from "./use-binding-flow";

const BODY = "text-[13px] leading-relaxed text-[var(--foreground)]";
const WARN = "text-[12.5px] leading-relaxed text-amber-700 dark:text-amber-400";
const ERROR = "text-[12.5px] leading-relaxed text-red-600 dark:text-red-400";

/**
 * 一次扫码绑定的面板：二维码、「扫了没有」的状态、微信要验证码时的输入框，
 * 以及过期、被拒绝时的下一步。外观照官方的扫码面板（`WeixinQrLogin`）：
 * 官方设置页里的嵌套面板底色、白底的二维码块、12px 说明。
 */
export function BindPanel({
  flow,
  codeProblem,
  busy,
  onSubmitCode,
  onRetry,
  onCancel,
}: {
  flow: BindingFlow;
  /** 提交验证码失败的稳定短码，空串表示没有。 */
  codeProblem: string;
  /** 正在换一个新的二维码。 */
  busy: boolean;
  onSubmitCode: (code: string) => Promise<void>;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const svg = safeQrSvg(flow.session.qr_svg);
  const showCode = flow.status === "waiting" || flow.status === "scanned";
  const parent = flow.args.role === "parent";

  async function submit() {
    const value = code.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      await onSubmitCode(value);
      setCode("");
    } finally {
      setSending(false);
    }
  }

  const ended = ["expired", "blocked", "already_bound", "failed"].includes(flow.status);
  const canRetry = ended && flow.status !== "blocked" && flow.status !== "already_bound";

  return (
    <div className={cn(subPanelClass, "dt-detail-in mt-4 p-4")} data-testid="wechat-bind-panel" aria-live="polite">
      {showCode ? (
        <div className="dt-detail-in flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          {svg ? (
            <div
              className="h-40 w-40 shrink-0 rounded-md bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
              // 服务端用 qrcode 库画的路径图，上面 safeQrSvg 已经确认过没有脚本。
              dangerouslySetInnerHTML={{ __html: svg }}
              role="img"
              aria-label={t("WeChat QR code")}
            />
          ) : (
            <div className={cn(META_TEXT, "min-w-0 flex-1")}>
              <p>{t("The QR code image is not available. Open this address in WeChat:")}</p>
              <p className="mt-1 break-all font-mono text-[11px]">{flow.session.qr_url}</p>
            </div>
          )}
          <div className="min-w-0 space-y-2 text-center sm:text-left">
            <p className={cn(BODY, "font-medium")}>
              {flow.status === "scanned"
                ? t("Scanned — confirm on your phone.")
                : parent
                  ? t("Ask your parent to scan this QR code with their own WeChat. It works for a few minutes.")
                  : t("Scan this QR code with your own WeChat. It works for a few minutes.")}
            </p>
            {svg && !parent ? (
              <p className={META_TEXT}>
                {t("On the same phone? Take a screenshot, then in WeChat choose Scan and pick it from the album.")}
              </p>
            ) : null}
            {/* 扫过之后就不再说「等待扫码」，不然学生会再扫一遍。 */}
            {flow.status === "waiting" ? (
              <p className={cn(META_TEXT, "flex items-center justify-center gap-1.5 sm:justify-start")}>
                <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
                {t("Waiting for a scan…")}
              </p>
            ) : null}
            {/* 取消放在文字下面，不单独占一行：窄屏居中，宽屏对齐到文字的左边。 */}
            <div>
              <Button variant="ghost" onClick={onCancel} className={cn(BUTTON_SIZE, "sm:-ml-3.5")}>
                {t("Cancel")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {flow.status === "need_verifycode" ? (
        <form
          className="dt-detail-in space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className={BODY}>{t("WeChat shows a verification code on the phone. Type it here.")}</p>
          {flow.codeSubmitted ? (
            <p role="alert" className={WARN}>
              {t("That code did not work. Check the number on the phone and try again.")}
            </p>
          ) : null}
          {codeProblem ? (
            <p role="alert" className={ERROR}>
              {wechatProblemText(t, codeProblem)}
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
            <label className="block text-[12px] font-medium text-[var(--foreground)]">
              {t("Verification code")}
              <input
                name="verification-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="send"
                spellCheck={false}
                maxLength={12}
                // 手机上字号不小于 16px，否则 iPhone 一点输入框页面就会被放大。
                className={cn(inputClass, "mt-1.5 text-base tabular-nums tracking-widest sm:text-[14px]")}
              />
            </label>
            <Button type="submit" disabled={!code.trim()} loading={sending} className={BUTTON_SIZE}>
              {t("Send code")}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel} className={BUTTON_SIZE}>
              {t("Cancel")}
            </Button>
          </div>
        </form>
      ) : null}

      {flow.status === "connected" ? (
        <p role="status" className={cn(BODY, "dt-detail-in font-medium")}>
          {t("Connected")}
        </p>
      ) : null}

      {ended ? (
        <p role="alert" className={cn(WARN, "dt-detail-in")}>
          {flow.status === "expired"
            ? t("This QR code has expired.")
            : flow.status === "blocked"
              ? t("Too many wrong verification codes. Wait a while, then try again.")
              : flow.status === "already_bound"
                ? t(
                    "This WeChat account is already connected here. Disconnect the old connection first if you want to connect again.",
                  )
                : wechatProblemText(t, flow.error)}
        </p>
      ) : null}

      {ended ? (
        <div className="dt-detail-in mt-4 flex flex-wrap items-center justify-end gap-2">
          {canRetry ? (
            <Button
              variant="secondary"
              onClick={onRetry}
              loading={busy}
              icon={<RefreshCw aria-hidden className="h-3.5 w-3.5" />}
              className={BUTTON_SIZE}
            >
              {t("Show a new QR code")}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onCancel} className={BUTTON_SIZE}>
            {t("Close")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
