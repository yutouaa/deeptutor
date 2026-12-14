"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { safeQrSvg, wechatProblemText } from "./copy";
import type { BindingFlow } from "./use-binding-flow";

const INPUT_CLASS =
  "w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]";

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
      className="mt-3 rounded-xl border border-[var(--border)]/70 bg-[var(--background)]/50 p-4"
      data-testid="wechat-bind-panel"
      aria-live="polite"
    >
      {showCode ? (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          {svg ? (
            <div
              className="h-[168px] w-[168px] shrink-0 rounded-lg bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
              // 服务端用 qrcode 库画的路径图，上面 safeQrSvg 已经确认过没有脚本。
              dangerouslySetInnerHTML={{ __html: svg }}
              role="img"
              aria-label={t("WeChat QR code")}
            />
          ) : (
            <div className="min-w-0 flex-1 text-xs text-[var(--muted-foreground)]">
              <p>{t("The QR code image is not available. Open this address in WeChat:")}</p>
              <p className="mt-1 break-all font-mono text-[11px]">{flow.session.qr_url}</p>
            </div>
          )}
          <div className="min-w-0 space-y-2 text-sm text-[var(--foreground)]">
            <p>
              {flow.status === "scanned"
                ? t("Scanned — confirm on your phone.")
                : parent
                  ? t("Ask your parent to scan this QR code with their own WeChat. It works for a few minutes.")
                  : t("Scan this QR code with your own WeChat. It works for a few minutes.")}
            </p>
            {svg && !parent ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("On the same phone? Take a screenshot, then in WeChat choose Scan and pick it from the album.")}
              </p>
            ) : null}
            <p className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
              <Loader2 size={12} className="animate-spin" aria-hidden />
              {t("Waiting for a scan…")}
            </p>
          </div>
        </div>
      ) : null}

      {flow.status === "need_verifycode" ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="text-sm text-[var(--foreground)]">
            {t("WeChat shows a verification code on the phone. Type it here.")}
          </p>
          {flow.codeSubmitted ? (
            <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
              {t("That code did not work. Check the number on the phone and try again.")}
            </p>
          ) : null}
          {codeProblem ? (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {wechatProblemText(t, codeProblem)}
            </p>
          ) : null}
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-label={t("Verification code")}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              className={INPUT_CLASS}
            />
            <button
              type="submit"
              disabled={!code.trim() || sending}
              className="shrink-0 rounded-lg bg-[var(--foreground)] px-3 py-2 text-sm font-medium text-[var(--background)] hover:opacity-90 disabled:opacity-50"
            >
              {t("Send code")}
            </button>
          </div>
        </form>
      ) : null}

      {flow.status === "connected" ? (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          {t("Connected")}
        </p>
      ) : null}

      {ended ? (
        <p role="alert" className="text-sm text-[var(--foreground)]">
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

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {ended && flow.status !== "blocked" && flow.status !== "already_bound" ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--foreground)] hover:bg-[var(--background)]/60 disabled:opacity-50"
          >
            <RefreshCw size={13} aria-hidden />
            {t("Show a new QR code")}
          </button>
        ) : null}
        {flow.status !== "connected" ? (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            {ended ? t("Close") : t("Cancel")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
