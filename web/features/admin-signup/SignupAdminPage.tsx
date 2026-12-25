"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass, selectClass, SettingsPageHeader } from "@/components/settings/shared";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { fetchAdminPlans } from "@/features/plans/api";
import type { TemplateVersion } from "@/features/plans/types";
import { normalizeLanguage } from "@/i18n/languages";
import { notify } from "@/lib/notifications";
import { Button, cn, EmptyState, Field, InlineAlert, Skeleton } from "@/shared/ui";
import {
  deleteSignupInvite,
  fetchSignupAdmin,
  revokeSignupInvite,
  saveSignupSettings,
  type SettingsPatch,
  type SignupAdminState,
  type SignupInvite,
  type SignupMode,
} from "./api";
import { CreateInviteDialog } from "./CreateInviteDialog";
import { InviteList } from "./InviteList";
import { MODE_COPY, MODES, parsePlanKey, planKey, planProblemText, sellablePlans } from "./model";

type Confirm =
  | { kind: "open" }
  | { kind: "revoke"; invite: SignupInvite }
  | { kind: "delete"; invite: SignupInvite };

/**
 * 「学生自助注册」后台页：三档开关、完全开放时的试用套餐和每日上限、邀请码列表。
 * 默认关闭；学生版的账号仍然由这里和「学生账号」页两处产生。
 */
export default function SignupAdminPage() {
  const { t, i18n } = useTranslation();
  const lang = normalizeLanguage(i18n.language);
  const [state, setState] = useState<SignupAdminState | null>(null);
  const [templates, setTemplates] = useState<TemplateVersion[]>([]);
  const [plansFailed, setPlansFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  // 完全开放的试用套餐和每日上限先在表单里改，按「保存」才发。
  const [trialPlan, setTrialPlan] = useState("");
  const [dailyLimit, setDailyLimit] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await fetchSignupAdmin();
      setState(next);
      setTrialPlan(next.settings.open_plan ? planKey(next.settings.open_plan) : "");
      setDailyLimit(String(next.settings.open_daily_limit));
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t("Failed to load the sign-up settings"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    // 套餐只是邀请码和试用套餐的候选项，读不出来不该挡住开关本身。
    fetchAdminPlans()
      .then((plans) => setTemplates(plans.templates))
      .catch(() => setPlansFailed(true));
  }, [load]);

  const plans = useMemo(() => sellablePlans(templates), [templates]);
  const settings = state?.settings;

  async function applySettings(patch: SettingsPatch) {
    if (saving) return;
    setSaving(true);
    setActionError("");
    try {
      const next = await saveSignupSettings(patch);
      setState((current) => (current ? { ...current, settings: next } : current));
      setTrialPlan(next.open_plan ? planKey(next.open_plan) : "");
      setDailyLimit(String(next.open_daily_limit));
    } catch (e) {
      setActionError(e instanceof Error ? t(e.message) : t("Failed to save the sign-up settings"));
    } finally {
      setSaving(false);
    }
  }

  function chooseMode(mode: SignupMode) {
    if (!settings || mode === settings.mode || saving) return;
    // 对全网开放不能一碰就生效：先问一句。
    if (mode === "open") setConfirm({ kind: "open" });
    else void applySettings({ mode });
  }

  function saveOpenSettings() {
    const limit = Number.parseInt(dailyLimit, 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000) {
      setActionError(t("The daily limit must be a whole number from 1 to 10000."));
      return;
    }
    const picked = trialPlan ? parsePlanKey(trialPlan) : null;
    void applySettings({
      open_daily_limit: limit,
      ...(picked ? { open_plan: picked } : { clear_open_plan: true }),
    });
  }

  async function runConfirmed() {
    if (!confirm || confirmBusy) return;
    const action = confirm;
    if (action.kind === "open") {
      setConfirm(null);
      await applySettings({ mode: "open" });
      return;
    }
    // 弹窗留到列表真的变了再关：先关掉的话，那一行要过两个请求才变，看着像没点上。
    setConfirmBusy(true);
    setActionError("");
    try {
      if (action.kind === "revoke") await revokeSignupInvite(action.invite.code);
      else await deleteSignupInvite(action.invite.code);
      await load();
    } catch (e) {
      const message = e instanceof Error ? t(e.message) : t("Failed to update the invite code");
      setActionError(message);
      // 页顶的报错在长列表下面看不见，再弹一条提示。
      notify(message, { tone: "error" });
    } finally {
      setConfirm(null);
      setConfirmBusy(false);
    }
  }

  const openSettingsDirty =
    settings !== undefined &&
    (trialPlan !== (settings.open_plan ? planKey(settings.open_plan) : "") ||
      dailyLimit !== String(settings.open_daily_limit));

  return (
    <div className="bg-[var(--background)]">
      <div className="mx-auto max-w-5xl">
        <SettingsPageHeader
          title={t("Student sign-up")}
          description={t("Let students create their own accounts, so you do not have to add each one by hand.")}
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw aria-hidden size={14} className={loading ? "animate-spin" : ""} />}
              onClick={() => void load()}
              disabled={loading}
            >
              {t("Refresh")}
            </Button>
          }
        />

        {error ? (
          <InlineAlert tone="danger" className="mb-4">
            {error}
          </InlineAlert>
        ) : null}
        {actionError ? (
          <InlineAlert tone="danger" className="mb-4">
            {actionError}
          </InlineAlert>
        ) : null}

        {!state && loading ? (
          <div className="space-y-3" role="status" aria-label={t("Loading")}>
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : null}

        {state && settings ? (
          <div className="space-y-8">
            <section aria-labelledby="signup-mode-heading" className="space-y-3">
              <h2 id="signup-mode-heading" className="text-sm font-semibold text-[var(--foreground)]">
                {t("Who can sign up")}
              </h2>
              <div role="radiogroup" aria-labelledby="signup-mode-heading" className="grid gap-3 sm:grid-cols-3">
                {MODES.map((mode) => {
                  const selected = settings.mode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={saving}
                      onClick={() => chooseMode(mode)}
                      className={cn(
                        "rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60",
                        selected
                          ? "border-[var(--primary)] bg-[var(--accent)]"
                          : "border-[var(--border)] hover:bg-accent/50",
                      )}
                    >
                      <span className="block text-sm font-medium text-[var(--foreground)]">
                        {t(MODE_COPY[mode].title)}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-[var(--muted-foreground)]">
                        {t(MODE_COPY[mode].body)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs leading-relaxed text-[var(--muted-foreground)]">
                {t("Students sign up at the Create account link on the sign-in page. Your own sign-in is not affected.")}
              </p>
            </section>

            {settings.mode === "open" ? (
              <section aria-labelledby="signup-open-heading" className="space-y-3">
                <h2 id="signup-open-heading" className="text-sm font-semibold text-[var(--foreground)]">
                  {t("Open sign-up")}
                </h2>
                <div className="grid gap-4 rounded-xl border border-[var(--border)] p-4 sm:grid-cols-2">
                  <Field
                    label={t("Trial plan")}
                    hint={t("Every new account gets this plan, and uses points that you pay for. Leave it empty to give none.")}
                  >
                    <select
                      name="trial_plan"
                      value={trialPlan}
                      onChange={(e) => setTrialPlan(e.target.value)}
                      disabled={saving}
                      className={selectClass}
                    >
                      <option value="">{t("No plan")}</option>
                      {plans.map((template) => (
                        <option key={planKey(template)} value={planKey(template)}>
                          {template.name}
                        </option>
                      ))}
                      {/* 试用套餐被停用或改版后，下拉里没有它：仍然列出来，免得保存时被悄悄清掉。 */}
                      {settings.open_plan && !plans.some((p) => planKey(p) === planKey(settings.open_plan!)) ? (
                        <option value={planKey(settings.open_plan)}>{settings.open_plan.name ?? ""}</option>
                      ) : null}
                    </select>
                  </Field>
                  <Field
                    label={t("New accounts per day")}
                    hint={t("Counted over the last 24 hours. Past this, sign-up pauses until tomorrow.")}
                  >
                    <input
                      type="number"
                      name="daily_limit"
                      inputMode="numeric"
                      min={1}
                      max={10000}
                      value={dailyLimit}
                      onChange={(e) => setDailyLimit(e.target.value)}
                      disabled={saving}
                      className={inputClass}
                    />
                  </Field>
                  {planProblemText(settings.open_plan) ? (
                    <InlineAlert tone="danger" className="sm:col-span-2">
                      {t(planProblemText(settings.open_plan) ?? "")}
                    </InlineAlert>
                  ) : null}
                  <div className="sm:col-span-2">
                    <Button size="sm" onClick={saveOpenSettings} loading={saving} disabled={!openSettingsDirty}>
                      {t("Save")}
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}

            <section aria-labelledby="signup-invites-heading" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="signup-invites-heading" className="text-sm font-semibold text-[var(--foreground)]">
                  {t("Invite codes")}
                </h2>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus aria-hidden size={14} />}
                  onClick={() => setShowCreate(true)}
                >
                  {t("New invite code")}
                </Button>
              </div>
              {plansFailed ? (
                <InlineAlert tone="warning">
                  {t("The plan list could not be loaded, so codes cannot carry a plan right now.")}
                </InlineAlert>
              ) : null}
              {state.invites.length === 0 ? (
                <EmptyState
                  title={t("No invite codes yet")}
                  description={t("Make a code, send the link to a student, and the account and plan are set up when they sign up.")}
                />
              ) : (
                <InviteList
                  invites={state.invites}
                  lang={lang}
                  onRevoke={(invite) => setConfirm({ kind: "revoke", invite })}
                  onDelete={(invite) => setConfirm({ kind: "delete", invite })}
                />
              )}
            </section>
          </div>
        ) : null}
      </div>

      {showCreate ? (
        <CreateInviteDialog plans={plansFailed ? [] : plans} onClose={() => setShowCreate(false)} onCreated={load} />
      ) : null}

      <ConfirmDialog
        open={confirm?.kind === "open"}
        title={t("Open sign-up to everyone?")}
        confirmLabel={t("Open sign-up")}
        onConfirm={() => void runConfirmed()}
        onCancel={() => setConfirm(null)}
      >
        {t("Anyone who finds the sign-up page can create an account. New accounts have no plan unless you set a trial plan, which spends points. You can switch back at any time; accounts already made stay.")}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm?.kind === "revoke"}
        title={t("Revoke this invite code?")}
        confirmLabel={t("Revoke code")}
        busyLabel={t("Working on it…")}
        busy={confirmBusy}
        tone="danger"
        onConfirm={() => void runConfirmed()}
        onCancel={() => setConfirm(null)}
      >
        {t("The code stops working at once. Accounts already made with it are not affected.")}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm?.kind === "delete"}
        title={t("Delete this invite code?")}
        confirmLabel={t("Delete")}
        busyLabel={t("Deleting…")}
        busy={confirmBusy}
        tone="danger"
        onConfirm={() => void runConfirmed()}
        onCancel={() => setConfirm(null)}
      >
        {t("It is removed from the list, along with the record of who signed up with it.")}
      </ConfirmDialog>
    </div>
  );
}
