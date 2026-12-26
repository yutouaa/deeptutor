"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { inputClass, selectClass } from "@/components/settings/shared";
import type { TemplateVersion } from "@/features/plans/types";
import { Button, Dialog, Field, InlineAlert } from "@/shared/ui";
import { createSignupInvite, type SignupInvite } from "./api";
import { EXPIRY_CHOICES, inviteLink, parsePlanKey, planKey } from "./model";

const FORM_ID = "create-invite-form";

/**
 * 做一个邀请码。挂载时才存在：每个字段都从头开始；做好之后对话框停在「这个码和链接」
 * 上，因为下一步就是把它发给学生。
 */
export function CreateInviteDialog({
  plans,
  onClose,
  onCreated,
}: {
  /** 能带的套餐（已按「最新版本、开着的套餐」筛过）。 */
  plans: readonly TemplateVersion[];
  onClose: () => void;
  /** 码做好之后跑一次（页面重新读列表）。 */
  onCreated: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("1");
  const [expiry, setExpiry] = useState("");
  const [plan, setPlan] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<SignupInvite | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  // 表单和刚按下的按钮在码做好后一起消失，焦点会掉到对话框后面的页面上：交给「复制链接」。
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (created) doneRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [created]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    const uses = Number.parseInt(maxUses, 10);
    if (!Number.isInteger(uses) || uses < 1 || uses > 10000) {
      setError(t("Uses must be a whole number from 1 to 10000."));
      return;
    }
    setSubmitting(true);
    try {
      const invite = await createSignupInvite({
        label: label.trim(),
        max_uses: uses,
        expires_in_days: expiry ? Number.parseInt(expiry, 10) : null,
        plan: plan ? parsePlanKey(plan) : null,
      });
      setCreated(invite);
      await onCreated();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t("Failed to create the invite code"));
    } finally {
      setSubmitting(false);
    }
  }

  async function copy(kind: "code" | "link", text: string) {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
    } catch {
      setCopyFailed(true);
    }
  }

  const link = created ? inviteLink(window.location.origin, created.code) : "";

  return (
    <Dialog
      open
      size="sm"
      title={created ? t("Invite code created") : t("New invite code")}
      closeLabel={t("Close")}
      closeTooltip={false}
      busy={submitting}
      onClose={onClose}
      footer={
        created ? (
          <Button onClick={onClose}>{t("Done")}</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" form={FORM_ID} loading={submitting}>
              {submitting ? t("Creating…") : t("Create")}
            </Button>
          </>
        )
      }
    >
      {created ? (
        <div ref={doneRef} className="grid gap-4" data-testid="created-invite">
          <p className="text-xs leading-relaxed text-[var(--muted-foreground)]">
            {created.plan
              ? t("Students who sign up with this code get {{plan}} right away.", {
                  plan: created.plan.name ?? "",
                })
              : t("Students who sign up with this code have no plan until you open one for them.")}
          </p>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium text-foreground">{t("Invite link")}</span>
            <input
              readOnly
              value={link}
              aria-label={t("Invite link")}
              onFocus={(event) => event.currentTarget.select()}
              className={inputClass}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={copied === "link" ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
                onClick={() => void copy("link", link)}
              >
                {copied === "link" ? t("Copied") : t("Copy link")}
              </Button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium text-foreground">{t("Invite code")}</span>
            <input
              readOnly
              value={created.code}
              aria-label={t("Invite code")}
              onFocus={(event) => event.currentTarget.select()}
              className={`${inputClass} tabular-nums`}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                size="sm"
                icon={copied === "code" ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
                onClick={() => void copy("code", created.code)}
              >
                {copied === "code" ? t("Copied") : t("Copy invite code")}
              </Button>
            </div>
          </div>
          {copyFailed ? (
            <p role="status" className="text-xs text-destructive">
              {t("Could not copy automatically. Select the text and copy it.")}
            </p>
          ) : null}
        </div>
      ) : (
        <form id={FORM_ID} onSubmit={handleSubmit} className="grid gap-4">
          <Field label={t("Note for yourself")} optionalLabel={t("(optional)")} hint={t("For you only, such as a class or a student's name.")}>
            <input
              type="text"
              name="label"
              value={label}
              maxLength={60}
              onChange={(e) => setLabel(e.target.value)}
              disabled={submitting}
              autoComplete="off"
              data-autofocus
              className={inputClass}
            />
          </Field>
          <Field label={t("Plan for the student")} hint={t("Opens when the student signs up, and the plan period starts that day.")}>
            <select
              name="plan"
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              disabled={submitting}
              className={selectClass}
            >
              <option value="">{t("No plan (I will open it by hand)")}</option>
              {plans.map((template) => (
                <option key={planKey(template)} value={planKey(template)}>
                  {template.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Times it can be used")}>
              <input
                type="number"
                name="max_uses"
                inputMode="numeric"
                min={1}
                max={10000}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                disabled={submitting}
                className={inputClass}
              />
            </Field>
            <Field label={t("Valid for")}>
              <select
                name="expires"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                disabled={submitting}
                className={selectClass}
              >
                {EXPIRY_CHOICES.map((choice) => (
                  <option key={choice.label} value={choice.days ?? ""}>
                    {t(choice.label)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        </form>
      )}
    </Dialog>
  );
}
