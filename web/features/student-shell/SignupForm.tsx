"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { fetchAuthStatus, signup, type SignupMode } from "@/lib/auth";
import { cn } from "@/shared/ui";
import { AiNoticeConfirm, AiNoticePanel } from "./AiNotice";
import { acknowledgeAiNotice } from "./first-login";
import { adoptStudentLanguage } from "./language";
import { signupErrorText, signupInputProblem } from "./signup-copy";

// 与登录页、首个管理员的注册表单同一套输入框样式。
const INPUT_CLASS = cn(
  "w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm",
  "text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] transition-shadow",
  "focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[var(--primary)]",
);
const LABEL_CLASS = "mb-1.5 block text-sm font-medium text-[var(--foreground)]";

const SUBMIT_CLASS = cn(
  "w-full rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)]",
  "transition-opacity hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50",
);

/**
 * 学生自助注册表单。建好账号就已经登录，直接进学习区；套餐由邀请码带上，
 * 没有套餐时聊天页会提示「请联系管理员」，和管理员手建的账号一样。
 * 码本来带着套餐却没开出来时，先停下来说一声：不说的话，学生以为注册好就能用了。
 *
 * 管理员建的账号第一次登录要先看 AI 须知、打勾才进得去；自己注册的账号没有那一步，
 * 所以同一份须知放在这里，不打勾就不能创建账号。和那边一样，只记在这台浏览器里。
 */
export function StudentSignupForm({
  mode,
  initialInviteCode = "",
}: {
  /** 只会是 "invite" 或 "open"：关闭时注册页根本不画这个表单。 */
  mode: Exclude<SignupMode, "closed">;
  /** 邀请链接 `/register?code=…` 带来的码，学生不用再抄一遍。 */
  initialInviteCode?: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // 账号建好了、套餐没开出来：这里放套餐的名字。
  const [unopenedPlan, setUnopenedPlan] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || !acknowledged) return;
    setError("");
    const problem = signupInputProblem({ username, password, confirmPassword, inviteCode, mode });
    if (problem) {
      setError(t(problem));
      return;
    }
    setLoading(true);
    const result = await signup(username.trim(), password, inviteCode);
    if (!result.ok) {
      setError(signupErrorText(t, result));
      setLoading(false);
      return;
    }
    if (result.planName && !result.planActivated) {
      setUnopenedPlan(result.planName);
      setLoading(false);
      return;
    }
    await enter();
  }

  async function enter() {
    setLoading(true);
    // 先问一遍「我是谁」：新账号的外壳（学生版）要在画第一帧之前就定下来，
    // 界面语言也要换成账号自己的（建号时写的中文）。换语言会让注册页重新挂载，它一看
    // 已经登录就直接进学习区，所以上面那句「套餐还没有开通」要在换语言之前给学生看完。
    const status = await fetchAuthStatus();
    acknowledgeAiNotice(status?.user_id ?? null);
    await adoptStudentLanguage();
    router.replace("/");
  }

  if (unopenedPlan !== null) {
    return (
      <div className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-8 py-8 shadow-sm">
        <div role="status" className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Your account is ready")}</h2>
          <p className="text-sm leading-relaxed text-[var(--muted-foreground)]">
            {t(
              "But your plan, {{plan}}, is not open yet. Tell your teacher or administrator your username, {{username}}, and ask them to open it. You can ask questions after that.",
              { plan: unopenedPlan, username: username.trim() },
            )}
          </p>
        </div>
        <button type="button" onClick={() => void enter()} disabled={loading} className={SUBMIT_CLASS}>
          {t("OK, go in")}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-8 py-8 shadow-sm">
        <div>
          <label htmlFor="signup-code" className={LABEL_CLASS}>
            {mode === "invite" ? t("Invite code") : t("Invite code (optional)")}
          </label>
          <input
            id="signup-code"
            name="invite_code"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            required={mode === "invite"}
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            className={cn(INPUT_CLASS, "font-mono tracking-wider")}
            placeholder="XXXX-XXXX-XXXX"
          />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {mode === "invite"
              ? t("Ask your teacher or administrator for an invite code.")
              : t("If you were given an invite code, enter it here to get your plan.")}
          </p>
        </div>

        <div>
          <label htmlFor="signup-username" className={LABEL_CLASS}>
            {t("Username")}
          </label>
          <input
            id="signup-username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="signup-password" className={LABEL_CLASS}>
            {t("Password")}
          </label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={INPUT_CLASS}
            placeholder="••••••••"
          />
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">{t("At least 8 characters")}</p>
        </div>

        <div>
          <label htmlFor="signup-confirm" className={LABEL_CLASS}>
            {t("Confirm password")}
          </label>
          <input
            id="signup-confirm"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={INPUT_CLASS}
            placeholder="••••••••"
          />
        </div>
      </div>

      <AiNoticePanel />

      <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm">
        <AiNoticeConfirm checked={acknowledged} onChange={setAcknowledged} />

        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <button type="submit" disabled={loading || !acknowledged} className={SUBMIT_CLASS}>
          {loading ? t("Creating account…") : t("Create account")}
        </button>
      </section>
    </form>
  );
}
