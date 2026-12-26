"use client";

import { useTranslation } from "react-i18next";
import { UserAvatar } from "@/components/UserAvatar";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { subPanelClass } from "@/components/ui/page-kit";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { formatJoinedDate } from "./format-date";

export interface AccountActionTarget {
  kind: "delete" | "disable";
  user: UserRecord;
}

/** Asks before switching an account off or deleting it. Restoring needs no question. */
export function AccountActionDialog({
  target,
  busy,
  lang,
  onConfirm,
  onCancel,
}: {
  target: AccountActionTarget | null;
  busy: boolean;
  lang: Language;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const disabling = target?.kind === "disable";
  return (
    <ConfirmDialog
      open={target !== null}
      title={disabling ? t("Disable account") : t("Delete user")}
      tone={disabling ? "default" : "danger"}
      confirmLabel={disabling ? t("Disable account") : t("Delete user")}
      busyLabel={disabling ? t("Disabling…") : t("Deleting…")}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      {target && (
        <>
          <div className={`${subPanelClass} flex items-center gap-3 px-3 py-2.5`}>
            <UserAvatar
              username={target.user.username}
              userId={target.user.id}
              avatar={target.user.avatar}
              role={target.user.role}
              size={32}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--foreground)]">{target.user.username}</p>
              <p className="text-xs text-[var(--muted-foreground)]">
                {t("Student user")}
                {" · "}
                {t("Joined {{date}}", { date: formatJoinedDate(target.user.created_at, lang) })}
              </p>
            </div>
          </div>
          <p className="mt-3">
            {disabling
              ? t(
                  "{{username}} will not be able to sign in, and devices that are signed in are signed out right away. Their data and plan are kept, and you can enable the account again at any time.",
                  { username: target.user.username },
                )
              : target.user.preset === "student"
                ? t(
                    "This permanently removes the student account together with their chats and photos. The plan record is kept. This cannot be undone.",
                  )
                : t("This permanently removes the student account and its assignments. This cannot be undone.")}
          </p>
        </>
      )}
    </ConfirmDialog>
  );
}

export function BatchDeleteDialog({
  open,
  usernames,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  usernames: string[];
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      open={open}
      title={t("Delete users")}
      tone="danger"
      confirmLabel={t("Delete users")}
      busyLabel={t("Deleting…")}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p>
        {t(
          "This permanently removes {{count}} accounts. A student's chats and photos are deleted with the account; plan records are kept. This cannot be undone.",
          { count: usernames.length },
        )}
      </p>
      <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-sm text-[var(--muted-foreground)]">
        {usernames.map((username) => (
          <li key={username} className="truncate">
            {username}
          </li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}
