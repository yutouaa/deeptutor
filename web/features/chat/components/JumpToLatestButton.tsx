"use client";

import { useEffect, useState, type RefObject } from "react";
import { ArrowDown } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Closer than this the end of the answer is as good as on screen. */
const AWAY_PX = 240;

/**
 * The way back to the newest line once the reader has scrolled away.
 *
 * Scrolling up, or tapping something inside an answer, stops the page from
 * following a reply that is still being written. On a wide screen the turn rail
 * offers a way back; on a phone nothing did, and nothing said that more text
 * was arriving below.
 */
export function JumpToLatestButton({
  scrollRootRef,
  followingRef,
  revision,
  onJump,
}: {
  scrollRootRef: RefObject<HTMLDivElement | null>;
  /** True while the page keeps itself at the end; then there is nothing to measure. */
  followingRef: RefObject<boolean>;
  /** Changes when the transcript does: text can grow with no scroll event. */
  revision: unknown;
  onJump: () => void;
}) {
  const { t } = useTranslation();
  const [away, setAway] = useState(false);

  useEffect(() => {
    const root = scrollRootRef.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      setAway(
        !followingRef.current &&
          root.scrollHeight - root.scrollTop - root.clientHeight > AWAY_PX,
      );
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(measure);
    };
    schedule();
    root.addEventListener("scroll", schedule, { passive: true });
    return () => {
      root.removeEventListener("scroll", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [followingRef, revision, scrollRootRef]);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center">
      <button
        type="button"
        inert={!away}
        onClick={() => {
          setAway(false);
          onJump();
        }}
        aria-label={t("Back to the latest")}
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] shadow-md transition-[opacity,transform,color] duration-[var(--motion-base)] before:absolute before:-inset-1 before:content-[''] hover:text-[var(--foreground)] active:scale-95 ${
          away ? "pointer-events-auto opacity-100" : "translate-y-1 opacity-0"
        }`}
      >
        <ArrowDown size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
