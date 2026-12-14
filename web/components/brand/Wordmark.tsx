"use client";

import Image from "next/image";
import { useTranslation } from "react-i18next";

/**
 * The DeepTutor mark and handwritten wordmark, drawn the same way the learning
 * shells draw them (`/brand/color-logo.png` + `/brand/color-word.png`), so the
 * sign-in page, the register page and the admin back office show one brand
 * instead of each drawing its own. `height` is the pixel height of both images.
 */
export default function Wordmark({
  height = 22,
  priority = false,
  className = "",
}: {
  height?: number;
  priority?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {/* The mark is decoration; the wordmark carries the name. */}
      <Image
        src="/brand/color-logo.png"
        alt=""
        width={height}
        height={height}
        priority={priority}
        style={{ height, width: height }}
      />
      <Image
        src="/brand/color-word.png"
        alt={t("DeepTutor")}
        width={1200}
        height={310}
        priority={priority}
        sizes="160px"
        style={{ height, width: "auto" }}
      />
    </span>
  );
}
