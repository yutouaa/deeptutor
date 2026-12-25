"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "@/components/UserAvatar";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { logout } from "@/lib/auth";
import { changeOwnPassword, getProfile, setOwnGrade, type ProfileInfo } from "@/lib/profile-api";
import { StudentWechatCard } from "@/features/wechat/StudentWechatCard";
import { BUTTON_SIZE, HAIRLINE, META_TEXT, ROW_TEXT } from "@/features/wechat/ui";
import { Button, cn, Skeleton } from "@/shared/ui";
import { AccountSection, FIELD_INPUT, FIELD_SELECT, SECTION_BODY } from "./AccountSection";
import { AiNoticeConfirm, AiNoticeList } from "./AiNotice";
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

const FIELD_LABEL = "block text-[12px] font-medium text-[var(--foreground)]";
/** 官方设置页里的提示条；颜色各处自己加。 */
const BANNER = "rounded-xl border px-4 py-3 text-[13px] leading-relaxed";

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
    // 每张卡片自己带下边距（官方 SettingSection 的写法），这一层不再加间距。
    <div className="mx-auto w-full max-w-[640px] px-6 py-10">
      <header className="mb-5 flex items-center gap-3">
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
          {/* 官方设置页的页头（SettingsPageHeader）的字号；它放不下头像，所以写在这里。 */}
          <h1 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--foreground)]">
            {t("My account")}
          </h1>
          {profile?.username ? (
            <p className="mt-1 truncate text-[12.5px] leading-5 text-[var(--muted-foreground)]">
              {profile.username}
            </p>
          ) : profilePending ? (
            // 和用户名那一行一样高，名字来了下面不动。
            <div className="mt-1 flex h-5 items-center">
              <Skeleton className="h-3.5 w-24" />
            </div>
          ) : null}
        </div>
      </header>

      {firstLogin && !passwordDone ? (
        <div
          role="status"
          className={cn(BANNER, "mb-4 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400")}
        >
          {t("You are still using the password an administrator gave you. Please set your own below.")}
        </div>
      ) : null}

      <AccountSection
        title={t("Grade")}
        description={t("Tell the tutor your grade so the explanations fit what you are learning.")}
      >
        <div className={cn(SECTION_BODY, "flex items-center gap-3")}>
          <GradeSelect
            aria-label={t("Grade")}
            value={profile?.grade}
            onChange={changeGrade}
            disabled={profile === null || gradeStatus === "saving"}
            // 还不知道年级时只留空框，不先写「没选」再跳成真的年级。
            className={cn(FIELD_SELECT, "max-w-[12rem]", profilePending && "text-transparent")}
          />
          <span role="status" className={META_TEXT}>
            {gradeStatus === "saved" ? t("Saved") : gradeStatus === "failed" ? t("Could not save. Please try again.") : ""}
          </span>
        </div>
      </AccountSection>

      {canChangePassword ? (
        <AccountSection title={t("Password")} description={t("Change your password")}>
          <form
            className={cn(SECTION_BODY, "grid gap-3")}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {error ? (
              <div role="alert" className={cn(BANNER, "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400")}>
                {error}
              </div>
            ) : null}
            {notice ? (
              <div
                role="status"
                className={cn(BANNER, "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}
              >
                {notice}
              </div>
            ) : null}
            <label className={FIELD_LABEL}>
              {t("Current password")}
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                disabled={busy}
                autoComplete="current-password"
                className={cn(FIELD_INPUT, "mt-1.5")}
              />
            </label>
            <label className={FIELD_LABEL}>
              {t("New password")}
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={busy}
                autoComplete="new-password"
                className={cn(FIELD_INPUT, "mt-1.5")}
              />
            </label>
            <label className={FIELD_LABEL}>
              {t("Confirm new password")}
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={busy}
                autoComplete="new-password"
                className={cn(FIELD_INPUT, "mt-1.5")}
              />
            </label>
            <div>
              <Button
                type="submit"
                variant="secondary"
                loading={busy}
                disabled={!currentPassword || !newPassword || !confirmPassword}
                className={BUTTON_SIZE}
              >
                {t("Update password")}
              </Button>
            </div>
          </form>
        </AccountSection>
      ) : null}

      <AccountSection title={t("Before you start")}>
        <AiNoticeList className={cn(ROW_TEXT, "pb-4 pt-1")} />
        {/* 第一次登录：看完须知，就在同一张卡片里打勾、进去。 */}
        {firstLogin ? (
          <div className={cn(HAIRLINE, "space-y-3 py-4")}>
            <AiNoticeConfirm checked={acknowledged} onChange={setAcknowledged} />
            <Button onClick={enter} disabled={!canEnter} className={cn(BUTTON_SIZE, "w-full")}>
              {t("Start learning")}
            </Button>
            {!passwordDone ? <p className={META_TEXT}>{t("Set your own password first.")}</p> : null}
          </div>
        ) : null}
      </AccountSection>

      {/* 第一次登录那一页先把密码和须知办完，微信和桌面图标的事放在之后。 */}
      {firstLogin ? null : (
        <div hidden={!cardsShown}>
          <LearningNotesCard onSettled={onNotesKnown} />
          <ParentLinkNotice onSettled={onParentLinkKnown} />
          <StudentWechatCard onSettled={onWechatKnown} />
          <HomeScreenCard />
        </div>
      )}

      <AccountSection
        testId="sign-out"
        className={cardsShown ? "dt-detail-in" : "invisible"}
        title={t("Sign out")}
        description={t("End your session on this device")}
      >
        <div className={SECTION_BODY}>
          <Button
            variant="secondary"
            onClick={() => void signOut()}
            loading={signingOut}
            icon={<LogOut aria-hidden className="h-3.5 w-3.5" />}
            className={cn(BUTTON_SIZE, "text-red-600 dark:text-red-400")}
          >
            {t("Sign out")}
          </Button>
        </div>
      </AccountSection>
    </div>
  );
}
