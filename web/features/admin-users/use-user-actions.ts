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
          { text: t("Set up a plan"), icon: CreditCard, href: studentPlanPath(user.id) },
          {
            text: t("Parent link"),
            icon: Link2,
            onSelect: () => onParentLink(user),
          },
        ]
      : []),
    ...(canManageAssignments
      ? [
          {
            text: t("Manage assignments"),
            icon: SlidersHorizontal,
            onSelect: () => onToggleExpand(user.id),
          },
        ]
      : []),
    {
      text: t("Reset password"),
      icon: KeyRound,
      onSelect: () => onResetPassword(user),
    },
    ...(isSelf
      ? []
      : [
          user.disabled
            ? {
                text: t("Enable"),
                icon: UserCheck,
                onSelect: () => onEnable(user),
                busy: enabling,
              }
            : {
                text: t("Disable"),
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
