"use client";

import { useState } from "react";
import { Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/components/settings/shared";
import { Button, cn, Field } from "@/shared/ui";
import { safeQrSvg, wechatProblemText } from "./copy";
import type { BindingFlow } from "./use-binding-flow";

/**
 * 一次扫码绑定的面板：二维码、「扫了没有」的状态、微信要验证码时的输入框，
 * 以及过期、被拒绝时的下一步。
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

  return (
    <div
      className="mt-4 rounded-xl border border-border bg-muted/40 p-4"
      data-testid="wechat-bind-panel"
      aria-live="polite"
    >
      {showCode ? (
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          {svg ? (
            <div
              className="h-44 w-44 shrink-0 rounded-xl border border-border bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
              // 服务端用 qrcode 库画的路径图，上面 safeQrSvg 已经确认过没有脚本。
              dangerouslySetInnerHTML={{ __html: svg }}
              role="img"
              aria-label={t("WeChat QR code")}
            />
          ) : (
            <div className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">
              <p>{t("The QR code image is not available. Open this address in WeChat:")}</p>
              <p className="mt-1 break-all font-mono">{flow.session.qr_url}</p>
            </div>
          )}
          <div className="min-w-0 space-y-2 text-center sm:text-left">
            <p className="text-sm font-medium leading-relaxed text-foreground">
              {flow.status === "scanned"
                ? t("Scanned — confirm on your phone.")
                : parent
                  ? t("Ask your parent to scan this QR code with their own WeChat. It works for a few minutes.")
                  : t("Scan this QR code with your own WeChat. It works for a few minutes.")}
            </p>
            {svg && !parent ? (
              <p className="text-xs leading-5 text-muted-foreground">
                {t("On the same phone? Take a screenshot, then in WeChat choose Scan and pick it from the album.")}
              </p>
            ) : null}
            <p className="flex items-center justify-center gap-1.5 text-xs leading-5 text-muted-foreground sm:justify-start">
              <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
              {t("Waiting for a scan…")}
            </p>
          </div>
        </div>
      ) : null}

      {flow.status === "need_verifycode" ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="text-sm leading-relaxed text-foreground">
            {t("WeChat shows a verification code on the phone. Type it here.")}
          </p>
          {flow.codeSubmitted ? (
            <p role="alert" className="flex items-start gap-2 text-sm leading-relaxed text-warning-foreground">
              <TriangleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0" />
              {t("That code did not work. Check the number on the phone and try again.")}
            </p>
          ) : null}
          {codeProblem ? (
            <p role="alert" className="flex items-start gap-2 text-sm leading-relaxed text-destructive">
              <TriangleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0" />
              {wechatProblemText(t, codeProblem)}
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Field label={t("Verification code")}>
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
                className={cn(inputClass, "text-base tabular-nums tracking-widest sm:text-[14px]")}
              />
            </Field>
            <Button type="submit" disabled={!code.trim()} loading={sending} className="min-h-11 sm:min-h-10">
              {t("Send code")}
            </Button>
          </div>
        </form>
      ) : null}

      {flow.status === "connected" ? (
        <p role="status" className="text-sm font-medium text-success-foreground">
          {t("Connected")}
        </p>
      ) : null}

      {ended ? (
        <p role="alert" className="flex items-start gap-2 text-sm leading-relaxed text-foreground">
          <TriangleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0 text-warning" />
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

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {ended && flow.status !== "blocked" && flow.status !== "already_bound" ? (
          <Button
            variant="secondary"
            onClick={onRetry}
            disabled={busy}
            icon={<RefreshCw aria-hidden className="h-4 w-4" />}
            className="min-h-11 sm:min-h-10"
          >
            {t("Show a new QR code")}
          </Button>
        ) : null}
        {flow.status !== "connected" ? (
          <Button variant="ghost" onClick={onCancel} className="min-h-11 sm:min-h-10">
            {ended ? t("Close") : t("Cancel")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
