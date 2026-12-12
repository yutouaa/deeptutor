"use client";

import Link from "next/link";
import { CreditCard, ShieldCheck, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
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
  const linkClass =
    "inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--card)]";

  return (
    <section
      aria-labelledby="student-access-note-title"
      className="rounded-2xl border border-[var(--border)] bg-[var(--background)]/50 p-5"
      data-testid="student-access-note"
    >
      <div className="flex items-start gap-3">
        <ShieldCheck size={20} className="mt-0.5 shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
        <div className="min-w-0">
          <h3 id="student-access-note-title" className="font-serif text-lg font-semibold">
            {t("A student's access is fixed by the account type")}
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-[var(--muted-foreground)]">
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
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href={studentPlanPath(userId)} className={linkClass}>
          <CreditCard size={15} aria-hidden="true" />
          {t("Plan details")}
        </Link>
        <Link href="/admin/users" className={linkClass}>
          <Users size={15} aria-hidden="true" />
          {t("Manage students")}
        </Link>
      </div>
    </section>
  );
}
