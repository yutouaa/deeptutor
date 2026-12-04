"use client";

import { useTranslation } from "react-i18next";

/**
 * The photos a student sent with a question, drawn at a size they can
 * recognise. The photo is the question itself, so it is not folded into the
 * quiet 16 px "attachments" row the other accounts get.
 *
 * Tapping a photo opens the full picture in its own tab. A `data:` picture
 * (the instant before the server hands back its own address) is shown but not
 * linked: browsers refuse to navigate to one.
 */
export function SentPhotos({ sources }: { sources: readonly string[] }) {
  const { t } = useTranslation();
  if (sources.length === 0) return null;
  return (
    <div className="mb-2 flex flex-wrap justify-end gap-2" data-testid="sent-photos">
      {sources.map((src, index) => {
        const picture = (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="h-28 w-28 object-cover sm:h-32 sm:w-32" />
        );
        const frame = "block overflow-hidden rounded-xl border border-[var(--border)]/60";
        return src.startsWith("data:") ? (
          <span key={`${index}-${src.slice(-16)}`} className={frame}>
            {picture}
          </span>
        ) : (
          <a
            key={`${index}-${src.slice(-16)}`}
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("Photo you sent")}
            className={`${frame} transition-opacity hover:opacity-90`}
          >
            {picture}
          </a>
        );
      })}
    </div>
  );
}
