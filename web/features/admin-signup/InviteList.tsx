"use client"

import { useState } from "react"
import { Check, Link2, Trash2, Undo2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatDate, type Language } from "@/lib/datetime"
import { HAIRLINE, META_TEXT, ROW_TITLE } from "@/components/ui/page-kit"
import { Button, cn, StatusChip } from "@/shared/ui"
import type { SignupInvite } from "./api"
import { inviteLink, planProblemText, STATUS_LABEL, STATUS_TONE } from "./model"

/** 邀请码列表：一行一个码，写着带什么套餐、用了几次、谁用的，能复制链接、撤销或删掉。 */
export function InviteList({
  invites,
  lang,
  onRevoke,
  onDelete,
}: {
  invites: readonly SignupInvite[]
  lang: Language
  onRevoke: (invite: SignupInvite) => void
  onDelete: (invite: SignupInvite) => void
}) {
  const { t } = useTranslation()
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  async function copyLink(invite: SignupInvite) {
    try {
      await navigator.clipboard.writeText(inviteLink(window.location.origin, invite.code))
      setCopiedCode(invite.code)
      window.setTimeout(
        () => setCopiedCode((current) => (current === invite.code ? null : current)),
        2000,
      )
    } catch {
      // 复制不了（权限、非 https）时，建码那一步已经把链接摆在输入框里；这里不再打扰。
    }
  }

  return (
    <ul>
      {invites.map((invite) => (
        <li
          key={invite.code}
          className={cn(
            HAIRLINE,
            "flex flex-col gap-1 py-3 first:border-t-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3",
          )}
          data-testid="invite-row"
        >
          <div className="grid min-w-0 gap-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={cn(ROW_TITLE, "tabular-nums tracking-wide")}>{invite.code}</span>
              <StatusChip tone={STATUS_TONE[invite.status]}>
                {t(STATUS_LABEL[invite.status])}
              </StatusChip>
              {invite.label ? (
                <span className="min-w-0 truncate text-[13px] text-[var(--foreground)]">
                  {invite.label}
                </span>
              ) : null}
            </div>
            <p className={META_TEXT}>
              {invite.plan?.name ? invite.plan.name : t("No plan")}
              {" · "}
              {t("Used {{used}} of {{max}}", { used: invite.used, max: invite.max_uses })}
              {" · "}
              {invite.expires_at
                ? t("Valid until {{date}}", { date: formatDate(new Date(invite.expires_at), lang) })
                : t("No expiry")}
            </p>
            {invite.status === "active" && planProblemText(invite.plan) ? (
              <p className={cn(META_TEXT, "text-destructive")} data-testid="invite-plan-problem">
                {t(planProblemText(invite.plan) ?? "")}
              </p>
            ) : null}
            {invite.redeemed.length > 0 ? (
              <p className={META_TEXT}>
                {t("Signed up with it: {{users}}", {
                  users: invite.redeemed.map((item) => item.username).join("、"),
                })}
              </p>
            ) : null}
          </div>
          <div className="-ml-2 flex shrink-0 items-center gap-1 sm:ml-0">
            {invite.status === "active" ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={
                    copiedCode === invite.code ? (
                      <Check aria-hidden size={14} />
                    ) : (
                      <Link2 aria-hidden size={14} />
                    )
                  }
                  onClick={() => void copyLink(invite)}
                  aria-label={t("Copy invite link for {{code}}", { code: invite.code })}
                >
                  {copiedCode === invite.code ? t("Copied") : t("Copy link")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Undo2 aria-hidden size={14} />}
                  onClick={() => onRevoke(invite)}
                  aria-label={t("Revoke invite code {{code}}", { code: invite.code })}
                >
                  {t("Revoke code")}
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                icon={<Trash2 aria-hidden size={14} />}
                onClick={() => onDelete(invite)}
                aria-label={t("Delete invite code {{code}}", { code: invite.code })}
              >
                {t("Delete")}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
