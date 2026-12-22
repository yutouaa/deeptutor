"use client";

import { useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { Check, Copy, Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { UserAvatar } from "@/components/UserAvatar";
import { inputClass } from "@/components/settings/shared";
import { parentLinkMessage, parentLinkUrl } from "@/features/parent-view/message";
import { STUDENT_INVITE_LANGUAGE } from "@/features/student-shell/invite";
import {
  createParentLink,
  getParentLink,
  revokeParentLink,
  type ParentLinkInfo,
  type UserRecord,
} from "@/lib/admin-api";
import { ensureLanguage } from "@/i18n/core";
import { Button, Dialog, InlineAlert, Skeleton } from "@/shared/ui";

import type { Language } from "@/lib/datetime";
import { formatJoinedDate } from "./format-date";

type Ask = "renew" | "off" | null;

/**
 * 管理员给一个学生开、换、关家长链接。链接就是凭据（家长不用账号），所以：
 * 重新生成和关闭都先问一句，因为旧链接会立刻打不开；发给家长的那段话在这里复制。
 */
export function ParentLinkDialog({
  user,
  lang,
  onClose,
}: {
  user: UserRecord;
  lang: Language;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [info, setInfo] = useState<ParentLinkInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [parentT, setParentT] = useState<TFunction | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    getParentLink(user.username)
      .then((value) => {
        if (!cancelled) setInfo(value);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : t("Failed to load the parent link"));
      });
    return () => {
      cancelled = true;
    };
  }, [user.username, t]);

  // 发给家长的话永远是中文，不跟着管理员界面的语言。
  useEffect(() => {
    let cancelled = false;
    void ensureLanguage(STUDENT_INVITE_LANGUAGE)
      .then(() => {
        if (!cancelled) setParentT(() => i18n.getFixedT(STUDENT_INVITE_LANGUAGE) as TFunction);
      })
      .catch(() => {
        if (!cancelled) setParentT(() => i18n.t as TFunction);
      });
    return () => {
      cancelled = true;
    };
  }, [i18n]);

  const active = info?.active === true && info.path !== null;
  const message =
    active && parentT && info?.path
      ? parentLinkMessage(
          {
            url: parentLinkUrl(typeof window === "undefined" ? "" : window.location.origin, info.path),
            username: user.username,
          },
          parentT,
        )
      : "";

  async function run(action: () => Promise<ParentLinkInfo | null>) {
    setBusy(true);
    setError("");
    setAsk(null);
    setCopied(false);
    try {
      const next = await action();
      setInfo(next ?? { active: false, path: null, created_at: null });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to update the parent link"));
    } finally {
      setBusy(false);
    }
  }

  const renew = () => createParentLink(user.username);
  const turnOff = async () => {
    await revokeParentLink(user.username);
    return null;
  };

  async function copy() {
    if (!message) return;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
      messageRef.current?.select();
    }
  }

  return (
    <Dialog
      open
      size="sm"
      title={t("Parent link")}
      closeLabel={t("Close")}
      closeTooltip={false}
      busy={busy}
      onClose={onClose}
      footer={
        active ? (
          <>
            <Button
              variant="ghost"
              icon={copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
              onClick={() => void copy()}
              disabled={!message || busy}
            >
              {copied ? t("Copied") : t("Copy message")}
            </Button>
            <Button onClick={onClose}>{t("Done")}</Button>
          </>
        ) : (
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("Close")}
          </Button>
        )
      }
    >
      <div className="grid gap-4" data-testid="parent-link-dialog">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
          <UserAvatar
            username={user.username}
            userId={user.id}
            avatar={user.avatar}
            role={user.role}
            size={32}
          />
          <p className="min-w-0 truncate text-sm font-medium text-foreground">{user.username}</p>
        </div>

        {loadError ? (
          <InlineAlert tone="danger">{loadError}</InlineAlert>
        ) : info === null ? (
          <Skeleton className="h-24 w-full" />
        ) : active ? (
          <>
            <p className="text-sm leading-5 text-muted-foreground">
              {t("The link is on.")}
              {info.created_at
                ? ` ${t("Made {{date}}", { date: formatJoinedDate(info.created_at, lang) })}`
                : ""}
            </p>
            <textarea
              ref={messageRef}
              readOnly
              rows={8}
              value={message}
              aria-label={t("Message to send")}
              onFocus={(event) => event.currentTarget.select()}
              className={`${inputClass} resize-none text-[13px] leading-relaxed`}
            />
            {copyFailed ? (
              <p role="status" className="text-xs text-destructive">
                {t("Could not copy automatically. Select the text and copy it.")}
              </p>
            ) : null}
            <p className="text-xs leading-5 text-muted-foreground">
              {t("Anyone who has the link can open it, so send it only to the parent.")}
            </p>

            {ask ? (
              <div
                role="group"
                aria-label={ask === "off" ? t("Turn off the link?") : t("Make a new link?")}
                className="grid gap-3 rounded-xl border border-border px-3 py-3"
              >
                <p className="text-sm leading-5 text-foreground">
                  {ask === "off"
                    ? t("Turn off the link? The parent will no longer be able to open it.")
                    : t("Make a new link? The old one stops working at once.")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={ask === "off" ? "danger" : "secondary"}
                    loading={busy}
                    onClick={() => void run(ask === "off" ? turnOff : renew)}
                  >
                    {ask === "off" ? t("Turn off") : t("Make a new link")}
                  </Button>
                  <Button variant="ghost" onClick={() => setAsk(null)} disabled={busy}>
                    {t("Keep it")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setAsk("renew")} disabled={busy}>
                  {t("Make a new link")}
                </Button>
                <Button variant="ghost" onClick={() => setAsk("off")} disabled={busy}>
                  {t("Turn off")}
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-sm leading-5 text-muted-foreground">
              {t(
                "Give a parent a link and they can see how many questions {{username}} asks each day, how many practice questions were right on the first try, how often a full solution was opened and how much of the quota is used. They need no account and cannot see chats or photos.",
                { username: user.username },
              )}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              {t("Anyone who has the link can open it, so send it only to the parent.")}
            </p>
            <div>
              <Button
                icon={<Link2 aria-hidden size={14} />}
                loading={busy}
                onClick={() => void run(renew)}
              >
                {busy ? t("Creating…") : t("Create parent link")}
              </Button>
            </div>
          </>
        )}

        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      </div>
    </Dialog>
  );
}
