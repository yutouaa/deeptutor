"use client";

import { CreditCard, KeyRound, Link2, SlidersHorizontal, Trash2, UserCheck, UserX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { studentPlanPath } from "@/features/student-shell/invite";
import type { UserRecord } from "@/lib/admin-api";
import type { RowActionSpec } from "./RowActions";

export interface UserActionHandlers {
  onToggleExpand: (userId: string) => void;
  onResetPassword: (user: UserRecord) => void;
  onParentLink: (user: UserRecord) => void;
  onEnable: (user: UserRecord) => void;
  onDisable: (user: UserRecord) => void;
  onDelete: (user: UserRecord) => void;
}

/** 对一个账号能做的事，按菜单里的顺序。 */
export function useUserActions(
  user: UserRecord,
  { isSelf, enabling, onToggleExpand, onResetPassword, onParentLink, onEnable, onDisable, onDelete }: UserActionHandlers & {
    isSelf: boolean;
    /** 恢复这个账号的请求还没回来。 */
    enabling: boolean;
  },
): RowActionSpec[] {
  const { t } = useTranslation();
  const isStudent = user.preset === "student";
  // A student's access is fixed by the account type; there is nothing to assign.
  const canManageAssignments = Boolean(user.id) && !isStudent;
  return [
    ...(isStudent
      ? [
          { text: t("Set up a plan"), label: `${t("Set up a plan")}: ${user.username}`, icon: CreditCard, href: studentPlanPath(user.id) },
          {
            text: t("Parent link"),
            label: t("Parent link of {{username}}", { username: user.username }),
            icon: Link2,
            onSelect: () => onParentLink(user),
          },
        ]
      : []),
    ...(canManageAssignments
      ? [
          {
            text: t("Manage assignments"),
            label: `${t("Manage assignments")}: ${user.username}`,
            icon: SlidersHorizontal,
            onSelect: () => onToggleExpand(user.id),
          },
        ]
      : []),
    {
      text: t("Reset password"),
      label: t("Reset password for {{username}}", { username: user.username }),
      icon: KeyRound,
      onSelect: () => onResetPassword(user),
    },
    ...(isSelf
      ? []
      : [
          user.disabled
            ? {
                text: t("Enable"),
                label: t("Enable {{username}}", { username: user.username }),
                icon: UserCheck,
                onSelect: () => onEnable(user),
                busy: enabling,
              }
            : {
                text: t("Disable"),
                label: t("Disable {{username}}", { username: user.username }),
                icon: UserX,
                onSelect: () => onDisable(user),
              },
        ]),
    {
      text: t("Delete"),
      icon: Trash2,
      onSelect: () => onDelete(user),
      disabled: isSelf,
      danger: true,
    },
  ];
}
