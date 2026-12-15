"use client";

import { useTranslation } from "react-i18next";
import { selectClass } from "@/components/settings/shared";
import { GRADE_GROUPS, parseGradeValue } from "./grades";

/**
 * 年级下拉：小学、初中、高中三组，第一项是「没选」。后台和学生账号页共用。
 * `id` 和 `aria-*` 照 `<select>` 原样透传，好让 `Field` 把标签接上。
 */
export function GradeSelect({
  value,
  onChange,
  disabled,
  className,
  ...rest
}: {
  value: number | null | undefined;
  onChange: (grade: number | null) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <select
      {...rest}
      value={value == null ? "" : String(value)}
      disabled={disabled}
      onChange={(event) => onChange(parseGradeValue(event.target.value))}
      className={className ?? selectClass}
    >
      <option value="">{t("Not set")}</option>
      {GRADE_GROUPS.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
