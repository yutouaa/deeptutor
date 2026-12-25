"use client";

import { useEffect, useState, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  SESSION_MENU_SURFACE,
  SessionMenuDivider,
  SessionMenuItem,
} from "@/components/sessions/SessionActionsMenu";
import { cn } from "@/shared/ui/styles";
import { useMenuPopover } from "@/shared/ui/useMenuPopover";

export interface RowActionSpec {
  /** 菜单里写的名字。 */
  text: string;
  /** 直接写在行里时的读屏名字，带上用户名：每行都有同名的按钮。 */
  label?: string;
  icon: LucideIcon;
  /** 去另一页的写 `href`，在这一页做的写 `onSelect`。 */
  href?: string;
  onSelect?: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** 正在做：菜单先打不开，「⋯」换成转圈。 */
  busy?: boolean;
}

/**
 * 一行的操作，收在一个「⋯」里，和历史记录、对话标题旁边那个是同一种菜单。每行排开五个按钮，
 * 八个学生就是四十个，名字反而找不着。
 */
export function RowActions({ username, actions }: { username: string; actions: readonly RowActionSpec[] }) {
  const { t } = useTranslation();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const busy = actions.some((action) => action.busy);

  return (
    <>
      <button
        ref={setTrigger}
        type="button"
        // 正在做时只是不理会点击。真的 disabled 会把焦点丢到页面开头。
        onClick={() => setOpen(!open && !busy)}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("More actions for {{username}}", { username })}
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--muted-foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] [@media(hover:hover)]:hover:bg-[var(--accent)] [@media(hover:hover)]:hover:text-[var(--foreground)] [@media(hover:none)]:h-11 [@media(hover:none)]:w-11",
          open && "bg-[var(--accent)] text-[var(--foreground)]",
        )}
      >
        {busy ? <Loader2 aria-hidden size={18} className="animate-spin" /> : <MoreHorizontal aria-hidden size={18} />}
      </button>
      {open && trigger && <Menu username={username} actions={actions} trigger={trigger} setOpen={setOpen} />}
    </>
  );
}

/** 菜单离按钮多远、离屏幕边至少多远。 */
const GAP = 4;
const EDGE = 12;

/**
 * 菜单放哪儿：右边和按钮对齐，下面放不下就往上开，上下都放不下（手机横过来只有 390 高）就挪到
 * 整张都看得见的地方。屏幕大小看 `documentElement`：iPhone、iPad 上两指放大以后 `innerWidth`
 * 会变小，和按钮的位置不是同一把尺子。
 */
function placeMenu(trigger: Element, items: number): CSSProperties {
  const { clientWidth, clientHeight } = document.documentElement;
  const anchor = trigger.getBoundingClientRect();
  // 每项 44，加上分隔线和边距。
  const height = items * 44 + 28;
  const side = { right: Math.max(EDGE, clientWidth - anchor.right), maxHeight: clientHeight - 2 * EDGE };
  if (anchor.bottom + GAP + height <= clientHeight - EDGE) {
    return { ...side, top: anchor.bottom + GAP, transformOrigin: "top right" };
  }
  if (anchor.top - GAP - height >= EDGE) {
    return { ...side, bottom: clientHeight - anchor.top + GAP, transformOrigin: "bottom right" };
  }
  return { ...side, top: Math.max(EDGE, clientHeight - height - EDGE), transformOrigin: "right" };
}

function Menu({
  username,
  actions,
  trigger,
  setOpen,
}: {
  username: string;
  actions: readonly RowActionSpec[];
  trigger: HTMLButtonElement;
  setOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const router = useRouter();
  const panel = useMenuPopover<HTMLDivElement>(true, setOpen, trigger);
  const count = actions.length;
  const [place, setPlace] = useState(() => placeMenu(trigger, count));
  // 跟着按钮走，不是一动就关：安卓上搜完名字点「⋯」，屏幕键盘收起来时窗口会变高，
  // 一变就关的话，菜单刚打开就没了。按钮滚出屏幕才关。
  useEffect(() => {
    const follow = () => {
      const { top, bottom } = trigger.getBoundingClientRect();
      if (bottom < 0 || top > document.documentElement.clientHeight) setOpen(false);
      else setPlace(placeMenu(trigger, count));
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [count, setOpen, trigger]);

  // 先把焦点还给「⋯」：接着打开的弹窗关掉时，焦点回到这一行，而不是页面开头。
  const leave = () => {
    trigger.focus({ preventScroll: true });
    setOpen(false);
  };
  const choose = ({ href, onSelect }: RowActionSpec) => {
    leave();
    if (href) router.push(href);
    onSelect?.();
  };
  const item = (action: RowActionSpec) => (
    <SessionMenuItem
      key={action.text}
      icon={action.icon}
      label={action.text}
      danger={action.danger}
      disabled={action.disabled}
      onClick={() => choose(action)}
    />
  );
  return createPortal(
    <div
      ref={panel}
      role="menu"
      aria-label={username}
      style={place}
      // 菜单画在页面最后面，不接住 Tab 的话焦点就跑到别处去了，菜单还开着。
      onKeyDown={(event) => event.key === "Tab" && leave()}
      className={cn(SESSION_MENU_SURFACE, "w-auto min-w-44 animate-pop-in")}
    >
      {actions.filter((action) => !action.danger).map(item)}
      <SessionMenuDivider />
      {actions.filter((action) => action.danger).map(item)}
    </div>,
    document.body,
  );
}
