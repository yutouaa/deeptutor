"use client";

import { useRef } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDevice } from "@/hooks/useDevice";
import { useTouchScreen } from "@/hooks/useTouchScreen";
import { Tooltip } from "@/shared/ui/Tooltip";

const BUTTON_CLASS =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted-foreground)] transition-[background-color,color,transform] duration-150 hover:bg-muted/55 hover:text-[var(--foreground)] active:scale-90 disabled:opacity-40 " +
  // 手指点的设备上格子大一圈；负边距把多出来的高度收回去，输入框不变高。
  "[@media(hover:none)]:-my-1.5 [@media(hover:none)]:h-11 [@media(hover:none)]:w-11";

/**
 * Photograph a problem or pick an image: how most students talk to the tutor.
 * On a phone or a tablet, held either way, the camera opens straight away; the
 * gallery picker is beside it.
 * Only drawn when the model can read images (the caller decides), so there is
 * never a button that accepts a photo and then ignores it.
 */
export function StudentAttachButtons({
  onPick,
  disabled = false,
}: {
  onPick: (files: File[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { isMobile, isTablet } = useDevice();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const touchScreen = useTouchScreen();
  // iPad 横过来有 1180 宽，按宽度算是「电脑」，拍照按钮就不见了。
  const handheld = isMobile || isTablet || touchScreen;

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    if (picked.length) onPick(picked);
    // Choosing the same photo twice must still fire `change`.
    event.target.value = "";
  };

  return (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      {handheld ? (
        <Tooltip label={t("Take a photo")} side="top">
          <button
            type="button"
            disabled={disabled}
            onClick={() => cameraRef.current?.click()}
            className={BUTTON_CLASS}
            aria-label={t("Take a photo")}
          >
            <Camera size={17} strokeWidth={1.7} />
          </button>
        </Tooltip>
      ) : null}
      <Tooltip label={t("Add an image")} side="top">
        <button
          type="button"
          disabled={disabled}
          onClick={() => galleryRef.current?.click()}
          className={BUTTON_CLASS}
          aria-label={t("Add an image")}
        >
          <ImagePlus size={17} strokeWidth={1.7} />
        </button>
      </Tooltip>
    </>
  );
}
