import { createElement, type CSSProperties } from "react";
import { AVATAR_ICONS, UserAvatar } from "@/components/UserAvatar";
import type { UserRecord } from "@/lib/admin-api";
import { AVATAR_COLORS, fallbackAvatarFor, parseAvatarMarker } from "@/lib/avatar";
import { cn } from "@/shared/ui/styles";

/** 「石板灰」调淡以后和停用的灰底分不开，换成偏蓝一点的。 */
const TINTS: Record<string, string> = { ...AVATAR_COLORS, slate: "#5b7fa8" };

/**
 * 名单里的头像：学生自己选的图标和颜色，底色调得很淡（官方卡片上的图标底就是这个样子），
 * 一整列看下来不扎眼。传过照片的还是照片；停用的变灰。名字就写在旁边，读屏不用再念一遍。
 */
export function AvatarTile({ user }: { user: Pick<UserRecord, "id" | "username" | "avatar" | "role" | "disabled"> }) {
  const marker = parseAvatarMarker(user.avatar);
  if (marker.kind === "image") {
    return (
      <span aria-hidden className={cn("shrink-0", user.disabled && "opacity-50 grayscale")}>
        <UserAvatar username={user.username} userId={user.id} avatar={user.avatar} role={user.role} size={40} suppressTitle />
      </span>
    );
  }
  const { icon, color } = marker.kind === "icon" ? marker : fallbackAvatarFor(user.username);
  return (
    <span
      aria-hidden
      style={{ "--tone": user.disabled ? "var(--muted-foreground)" : TINTS[color] } as CSSProperties}
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[color-mix(in_srgb,var(--tone)_14%,var(--background))] text-[var(--tone)] dark:bg-[color-mix(in_srgb,var(--tone)_24%,transparent)] dark:text-[color-mix(in_srgb,var(--tone)_65%,white)]",
        user.disabled && "opacity-60",
      )}
    >
      {createElement(AVATAR_ICONS[icon], { size: 19, strokeWidth: 1.7 })}
    </span>
  );
}
