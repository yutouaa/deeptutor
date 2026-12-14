"use client";

import { useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { importUsers, type UserImportResult } from "@/lib/admin-api";
import { Dialog } from "@/shared/ui";

/** Import accounts from a CSV file. Mount it only while it is open, so it always starts empty. */
export function ImportUsersDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  /** Runs after the import went through (the page reloads its list). */
  onImported: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<UserImportResult | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!file) {
      setError(t("Select a CSV file."));
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      setResult(await importUsers(file));
      await onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to import users"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open size="md" title={t("Import users")} closeLabel={t("Close")} closeTooltip={false} busy={submitting} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <label className="mb-3 block text-xs text-[var(--muted-foreground)]">
          {t("CSV file")}
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResult(null);
              setError("");
            }}
            disabled={submitting}
            data-autofocus
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]"
          />
        </label>

        <p className="mb-3 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
          {t("Header: username,password,preset. Only ordinary user accounts can be imported.")}
        </p>

        {error && (
          <p role="alert" className="mb-3 text-xs text-red-500">
            {error}
          </p>
        )}

        {result && (
          <div className="mb-4">
            <p className="text-sm font-medium text-[var(--foreground)]">
              {t("{{created}} created, {{failed}} failed", {
                created: result.created_count,
                failed: result.failed_count,
              })}
            </p>
            <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto text-xs text-[var(--muted-foreground)]">
              {result.results.map((row) => (
                <li key={`${row.row}-${row.username}`} className="flex items-start justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {t("Row {{row}}", { row: row.row })} · {row.username}
                  </span>
                  <span className={row.ok ? "shrink-0 text-emerald-600 dark:text-emerald-400" : "shrink-0 text-red-500"}>
                    {row.ok ? t("Created") : row.error}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-40"
          >
            {t("Close")}
          </button>
          <button
            type="submit"
            disabled={submitting || !file}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90 disabled:opacity-40"
          >
            <Upload size={14} />
            {submitting ? t("Importing…") : t("Import")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
