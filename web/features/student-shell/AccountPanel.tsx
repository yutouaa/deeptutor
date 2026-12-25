"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "@/components/UserAvatar";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { logout } from "@/lib/auth";
import { changeOwnPassword, getProfile, setOwnGrade, type ProfileInfo } from "@/lib/profile-api";
import { StudentWechatCard } from "@/features/wechat/StudentWechatCard";
import { cn, Skeleton } from "@/shared/ui";
import { AiNoticeConfirm, AiNoticePanel } from "./AiNotice";
import { GradeSelect } from "./GradeSelect";
import {
  acknowledgeAiNotice,
  hasAcknowledgedAiNotice,
  markPasswordChanged,
} from "./first-login";
import { HomeScreenCard } from "./HomeScreenCard";
import { LearningNotesCard } from "./LearningNotesCard";
import { ParentLinkNotice } from "./ParentLinkNotice";
import { STUDENT_HOME } from "./routes";

const INPUT_CLASS =
  "mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]";

/** 学习情况、家长链接、微信这几张卡片最多等这么久；有一个请求卡住时，不能把「退出登录」一直扣着。 */
const CARDS_WAIT_MS = 1_500;

/**
 * A student's account page: who they are, a password form, the AI content
 * notice and sign out. At first sign-in (`?change=1`, or the server still
 * says the assigned password is in use) it doubles as the entry gate: the
 * way into the chat is to set a password of their own and tick the notice.
 */
export function AccountPanel() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useAuthStatus();
  const [profile, setProfile] = useState<ProfileInfo | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [passwordSet, setPasswordSet] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  // Remembered once seen, so the entry gate stays up after the password changes.
  const [assignedPassword, setAssignedPassword] = useState(false);
  const [gradeStatus, setGradeStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [signingOut, setSigningOut] = useState(false);
  const [parentLinkKnown, setParentLinkKnown] = useState(false);
  const [wechatKnown, setWechatKnown] = useState(false);
  const [notesKnown, setNotesKnown] = useState(false);
  const [waitedEnough, setWaitedEnough] = useState(false);
  const onParentLinkKnown = useCallback(() => setParentLinkKnown(true), []);
  const onWechatKnown = useCallback(() => setWechatKnown(true), []);
  const onNotesKnown = useCallback(() => setNotesKnown(true), []);

  useEffect(() => {
    let alive = true;
    void getProfile()
      .then((next) => {
        if (!alive) return;
        setProfile(next);
        if (next.must_change_password) setAssignedPassword(true);
      })
      .catch(() => {
        if (alive) setProfileFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setWaitedEnough(true), CARDS_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    setAcknowledged(hasAcknowledgedAiNotice(userId));
  }, [userId]);

  const firstLogin = params.get("change") === "1" || assignedPassword;
  const canChangePassword = profile?.can_change_password !== false;
  // Nothing left to do when the password was never the assigned one.
  const passwordDone = passwordSet || (profile !== null && !profile.must_change_password);
  const canEnter = passwordDone && acknowledged;
  const profilePending = profile === null && !profileFailed;
  // 下面几张卡片各取各的数据：一起放出来，「退出登录」也等到那时，免得被一张张往下顶。
  const cardsShown = firstLogin || waitedEnough || (notesKnown && parentLinkKnown && wechatKnown);

  const submit = useCallback(async () => {
    setError(null);
    setNotice(null);
    if (newPassword.length < 8) {
      setError(t("Password must be at least 8 characters"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("Passwords do not match"));
      return;
    }
    setBusy(true);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice(t("Password updated"));
      setPasswordSet(true);
      setProfile((previous) => (previous ? { ...previous, must_change_password: false } : previous));
      markPasswordChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(
        message === "Current password is incorrect"
          ? t("Current password is incorrect")
          : message || t("Failed to change password"),
      );
    } finally {
      setBusy(false);
    }
  }, [confirmPassword, currentPassword, newPassword, t]);

  // 年级一改就存，存不上就放回去：下拉框上看到的永远是服务器记着的那个。
  const changeGrade = useCallback(
    (grade: number | null) => {
      const before = profile?.grade ?? null;
      setProfile((previous) => (previous ? { ...previous, grade } : previous));
      setGradeStatus("saving");
      void setOwnGrade(grade)
        .then(() => setGradeStatus("saved"))
        .catch(() => {
          setProfile((previous) => (previous ? { ...previous, grade: before } : previous));
          setGradeStatus("failed");
        });
    },
    [profile?.grade],
  );

  const enter = useCallback(() => {
    acknowledgeAiNotice(userId);
    router.replace(STUDENT_HOME);
  }, [router, userId]);

  const signOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await logout();
      router.replace("/login");
    } catch {
      // 断网也算退出（logout 自己接住了）；到这里是真出了岔子，把按钮还给学生再点一次。
      setSigningOut(false);
    }
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-4 px-6 py-10">
      <header className="flex items-center gap-3">
        {profile?.username ? (
          <UserAvatar
            username={profile.username}
            userId={profile.id}
            avatar={profile.avatar}
            role={profile.role}
            size={40}
            suppressTitle
          />
        ) : profilePending ? (
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
        ) : null}
        <div className="min-w-0">
          <h1 className="font-serif text-xl font-semibold text-[var(--foreground)]">{t("My account")}</h1>
          {profile?.username ? (
            <p className="truncate text-sm text-[var(--muted-foreground)]">{profile.username}</p>
          ) : profilePending ? (
            // 和用户名那一行一样高（text-sm 的行高 20px），名字来了下面不动。
            <div className="flex h-5 items-center">
              <Skeleton className="h-3.5 w-24" />
            </div>
          ) : null}
        </div>
      </header>

      {firstLogin && !passwordDone ? (
        <div
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400"
        >
          {t("You are still using the password an administrator gave you. Please set your own below.")}
        </div>
      ) : null}

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm">
        <label htmlFor="student-grade" className="text-sm font-semibold text-[var(--foreground)]">
          {t("Grade")}
        </label>
        <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
          {t("Tell the tutor your grade so the explanations fit what you are learning.")}
        </p>
        <div className="mt-3 flex items-center gap-3">
          <GradeSelect
            id="student-grade"
            value={profile?.grade}
            onChange={changeGrade}
            disabled={profile === null || gradeStatus === "saving"}
            // 还不知道年级时只留空框，不先写「没选」再跳成真的年级。
            className={cn(
              INPUT_CLASS,
              "mt-0 max-w-[12rem] bg-[var(--card)]",
              profilePending && "text-transparent",
            )}
          />
          <span role="status" className="text-xs text-[var(--muted-foreground)]">
            {gradeStatus === "saved" ? t("Saved") : gradeStatus === "failed" ? t("Could not save. Please try again.") : ""}
          </span>
        </div>
      </section>

      {canChangePassword ? (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Password")}</h2>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">{t("Change your password")}</p>
          {error ? (
            <div role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div role="status" className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-600 dark:text-emerald-400">
              {notice}
            </div>
          ) : null}
          <form
            className="mt-3 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="block text-xs text-[var(--muted-foreground)]">
              {t("Current password")}
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                disabled={busy}
                autoComplete="current-password"
                className={INPUT_CLASS}
              />
            </label>
            <label className="block text-xs text-[var(--muted-foreground)]">
              {t("New password")}
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={busy}
                autoComplete="new-password"
                className={INPUT_CLASS}
              />
            </label>
            <label className="block text-xs text-[var(--muted-foreground)]">
              {t("Confirm new password")}
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={busy}
                autoComplete="new-password"
                className={INPUT_CLASS}
              />
            </label>
            <div>
              <button
                type="submit"
                disabled={busy || !currentPassword || !newPassword || !confirmPassword}
                aria-busy={busy || undefined}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--foreground)] transition-colors hover:bg-[color-mix(in_srgb,var(--muted)_60%,transparent)] disabled:opacity-50 sm:[@media(hover:hover)]:min-h-10"
              >
                {busy ? <Loader2 size={14} aria-hidden className="animate-spin" /> : null}
                {t("Update password")}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <AiNoticePanel />

      {/* 第一次登录那一页先把密码和须知办完，微信和桌面图标的事放在之后。
          几张都没有内容时这一层是空的，`empty:hidden` 让它不占那道间距。 */}
      {firstLogin ? null : (
        <div hidden={!cardsShown} className="space-y-4 empty:hidden">
          <LearningNotesCard onSettled={onNotesKnown} />
          <ParentLinkNotice onSettled={onParentLinkKnown} />
          <StudentWechatCard onSettled={onWechatKnown} />
          <HomeScreenCard />
        </div>
      )}

      {firstLogin ? (
        <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm">
          <AiNoticeConfirm checked={acknowledged} onChange={setAcknowledged} />
          <button
            type="button"
            onClick={enter}
            disabled={!canEnter}
            className="w-full rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("Start learning")}
          </button>
          {!passwordDone ? (
            <p className="text-xs text-[var(--muted-foreground)]">{t("Set your own password first.")}</p>
          ) : null}
        </section>
      ) : null}

      <section
        className={cn(
          "flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm",
          cardsShown ? "dt-detail-in" : "invisible",
        )}
      >
        <div>
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Sign out")}</h2>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">{t("End your session on this device")}</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={signingOut}
          aria-busy={signingOut || undefined}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-red-500/40 px-3 text-sm text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400 sm:[@media(hover:hover)]:min-h-10"
        >
          {signingOut ? (
            <Loader2 size={14} aria-hidden className="animate-spin" />
          ) : (
            <LogOut size={14} aria-hidden />
          )}
          {t("Sign out")}
        </button>
      </section>
    </div>
  );
}
