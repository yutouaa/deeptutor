"use client";

import Link from "next/link";
import { CreditCard, ShieldCheck, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HEADER_BUTTON, ROW_TEXT, ROW_TITLE, subPanelClass } from "@/components/ui/page-kit";
import { cn } from "@/shared/ui";
import { studentPlanPath } from "./invite";

/**
 * 授权页里学生账号的位置。
 *
 * 学生能用什么由账号类型在服务端定死（只有问答、解题、出题和图片），没有可分配的东西；
 * 能用哪些模型、有多少点数看套餐。以前这里照样摆出知识库、技能、工具的勾选框，
 * 勾了也不会生效，管理员只会对着它犯疑。现在改成一段说明，并给出去套餐页、回学生列表的入口。
 */
export function StudentAccessNote({ userId }: { userId: string }) {
  const { t } = useTranslation();

  return (
    <section
      aria-labelledby="student-access-note-title"
      className={cn(subPanelClass, "p-4")}
      data-testid="student-access-note"
    >
      <div className="flex items-start gap-3">
        <ShieldCheck size={16} strokeWidth={1.8} className="mt-0.5 shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
        <div className="min-w-0">
          <h3 id="student-access-note-title" className={ROW_TITLE}>
            {t("A student's access is fixed by the account type")}
          </h3>
          <ul className={cn(ROW_TEXT, "mt-2 list-disc space-y-1.5 pl-4")}>
            <li>
              {t(
                "A student can ask questions, have problems solved and practise with generated questions, and can send photos of their work.",
              )}
            </li>
            <li>
              {t(
                "Knowledge bases, tools, partners and every other page stay closed on the server, so there is nothing to assign here.",
              )}
            </li>
            <li>{t("The models a student can use, and how many points they have, come from their plan.")}</li>
          </ul>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={studentPlanPath(userId)} className={HEADER_BUTTON}>
          <CreditCard size={14} aria-hidden="true" />
          {t("Plan details")}
        </Link>
        <Link href="/admin/users" className={HEADER_BUTTON}>
          <Users size={14} aria-hidden="true" />
          {t("Manage students")}
        </Link>
      </div>
    </section>
  );
}
