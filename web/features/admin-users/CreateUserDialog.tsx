"use client";

import { useState, type FormEvent } from "react";
import { Wand2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StudentInviteCard } from "@/features/student-shell/InviteCard";
import { createUser, type AccountPreset } from "@/lib/admin-api";
import { generatePassword } from "@/lib/random-password";
import { Dialog } from "@/shared/ui";
import { presetLabel } from "./preset-label";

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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ userId: string; username: string; password: string } | null>(null);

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
      const account = await createUser(name, password, preset);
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
    >
      {created ? (
        <StudentInviteCard
          showHeading={false}
          userId={created.userId}
          username={created.username}
          password={created.password}
          onDone={onClose}
        />
      ) : (
        <form onSubmit={handleSubmit}>
          <label className="mb-3 block text-xs text-[var(--muted-foreground)]">
            {t("Username (or email)")}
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
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]"
            />
          </label>

          <div className="mb-4">
            <label htmlFor="create-user-password" className="block text-xs text-[var(--muted-foreground)]">
              {t("Password (≥ 8 chars)")}
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="create-user-password"
                name="password"
                type={showPassword ? "text" : "password"}
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                autoComplete="new-password"
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]"
              />
              <button
                type="button"
                onClick={() => {
                  setPassword(generatePassword());
                  setShowPassword(true);
                }}
                disabled={submitting}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--background)] disabled:opacity-40"
              >
                <Wand2 size={14} />
                {t("Generate")}
              </button>
            </div>
          </div>

          <fieldset className="mb-4">
            <legend className="mb-1.5 block text-xs text-[var(--muted-foreground)]">{t("Account preset")}</legend>
            <div
              className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--muted)]/50 p-1"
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
                  className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    preset === value
                      ? "bg-[var(--card)] text-[var(--foreground)] shadow-sm"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {presetLabel(t, value)}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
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

          {error && (
            <p role="alert" className="mb-3 text-xs text-red-500">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-40"
            >
              {t("Cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90 disabled:opacity-40"
            >
              {submitting ? t("Creating…") : t("Create")}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
