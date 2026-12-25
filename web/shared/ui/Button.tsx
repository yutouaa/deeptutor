"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "./styles";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground shadow-sm hover:brightness-95 active:brightness-90",
  secondary:
    "border border-border bg-secondary text-secondary-foreground hover:bg-muted active:bg-accent",
  danger:
    "bg-destructive text-destructive-foreground shadow-sm hover:brightness-95 active:brightness-90",
  ghost:
    "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-accent",
};

// 手指点的设备上不矮于 44px，不管屏幕多宽。
const sizes: Record<ButtonSize, string> = {
  sm: "min-h-8 rounded-lg px-3 text-xs [@media(hover:none)]:min-h-11",
  md: "min-h-10 rounded-xl px-4 text-sm [@media(hover:none)]:min-h-11",
  lg: "min-h-12 rounded-xl px-5 text-base",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      loading = false,
      icon,
      children,
      className,
      disabled,
      type = "button",
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "relative inline-flex items-center justify-center gap-2 font-medium transition-[background-color,color,box-shadow,filter] duration-[var(--motion-fast)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
          variants[variant],
          sizes[size],
          className,
        )}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && icon ? (
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
        ) : (
          icon
        )}
        {/* Without an icon to replace, the spinner sits over the label: making
            room for it would widen the button and push the one beside it. */}
        {loading && !icon ? (
          <>
            <Loader2 aria-hidden className="absolute h-4 w-4 animate-spin" />
            <span className="inline-flex items-center gap-2 opacity-0">{children}</span>
          </>
        ) : (
          children
        )}
      </button>
    );
  },
);

export default Button;
