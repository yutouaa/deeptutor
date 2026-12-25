"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Wand2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GradeSelect } from "@/features/student-shell/GradeSelect";
import { StudentInviteCard } from "@/features/student-shell/InviteCard";
import { createUser, type AccountPreset } from "@/lib/admin-api";
import { generatePassword } from "@/lib/random-password";
import { inputClass } from "@/components/settings/shared";
import { Button, Dialog, Field, InlineAlert } from "@/shared/ui";
import { presetLabel } from "./preset-label";

const FORM_ID = "create-user-form";
const PRESETS: readonly AccountPreset[] = ["student", "standard", "learner", "custom"];

/**
 * Add an account. Mount it only while it is open: every field then starts fresh, and the
 * initial password is gone as soon as the dialog is. For a student the dialog stays open on the
 * invite message, because the next step is sending the student their login.
 */
export function CreateUserDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  /** Runs after the account exists (the page reloads its list). */
  onCreated: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  // A generated password is shown in the clear so it can be read off and sent.
  const [showPassword, setShowPassword] = useState(false);
  // Invited students are what this deployment hands out accounts for, so that
  // is what a new account is unless the administrator picks something else.
  const [preset, setPreset] = useState<AccountPreset>("student");
  // 只有学生有年级，选填：不知道就留空，学生自己在账号页也能补。
  const [grade, setGrade] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ userId: string; username: string; password: string } | null>(null);

  // The form (and the button that was pressed) goes away once the account exists, which drops
  // focus onto the page behind the dialog. Hand it to the invite message, ready to copy.
  const inviteRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (created) inviteRef.current?.querySelector<HTMLElement>("textarea")?.focus();
  }, [created]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    const name = username.trim();
    if (!name) {
      setError(t("Username is required."));
      return;
    }
    if (password.length < 8) {
      setError(t("Password must be at least 8 characters."));
      return;
    }
    setSubmitting(true);
    try {
      const account = await createUser(name, password, preset, preset === "student" ? grade : null);
      if (preset === "student") {
        // Stay in the dialog: the next step is sending the student their login.
        setCreated({ userId: account.user_id, username: name, password });
      } else {
        onClose();
      }
      await onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to create user"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      size="sm"
      title={created ? t("Account created") : t("Add user")}
      closeLabel={t("Close")}
      closeTooltip={false}
      busy={submitting}
      // The one-time password on the invite step must not go on a stray click outside the card.
      closeOnBackdrop={!created}
      onClose={onClose}
      footer={
        created ? undefined : (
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
        <div ref={inviteRef}>
          <StudentInviteCard
            showHeading={false}
            userId={created.userId}
            username={created.username}
            password={created.password}
            onDone={onClose}
          />
        </div>
      ) : (
        <form id={FORM_ID} onSubmit={handleSubmit} className="grid gap-4">
          <Field label={t("Username (or email)")}>
            <input
              type="text"
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              data-autofocus
              className={inputClass}
            />
          </Field>

          <div className="grid gap-1.5">
            <label htmlFor="create-user-password" className="text-sm font-medium text-foreground">
              {t("Password (≥ 8 chars)")}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="create-user-password"
                name="password"
                type={showPassword ? "text" : "password"}
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                autoComplete="new-password"
                className={`${inputClass} min-w-0 flex-1`}
              />
              <Button
                variant="secondary"
                icon={<Wand2 aria-hidden size={14} />}
                onClick={() => {
                  setPassword(generatePassword());
                  setShowPassword(true);
                }}
                disabled={submitting}
                className="shrink-0"
              >
                {t("Generate")}
              </Button>
            </div>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-foreground">{t("Account preset")}</legend>
            <div
              className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
              role="group"
              aria-label={t("Account preset")}
            >
              {PRESETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={submitting}
                  aria-pressed={preset === value}
                  onClick={() => setPreset(value)}
                  className={`min-h-8 rounded-lg px-2 text-xs font-medium transition-colors [@media(hover:none)]:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 ${
                    preset === value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {presetLabel(t, value)}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {preset === "student"
                ? t(
                    "A simple study page for invited students: Q&A, solving and practice questions with photos, on the model their plan names.",
                  )
                : preset === "learner"
                  ? t("Chat and Immersive Reading only, with uploads and tools disabled until assigned.")
                  : preset === "custom"
                    ? t("Create an ordinary account, then customize its assignments.")
                    : t("Create an ordinary account with the default workspace behavior.")}
            </p>
          </fieldset>

          {preset === "student" && (
            <Field
              label={t("Grade")}
              optionalLabel={t("(optional)")}
              hint={t("The tutor explains at this level. The student can change it on their account page.")}
            >
              <GradeSelect value={grade} onChange={setGrade} disabled={submitting} />
            </Field>
          )}

          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        </form>
      )}
    </Dialog>
  );
}
