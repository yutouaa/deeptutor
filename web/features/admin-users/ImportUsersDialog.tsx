"use client";

import { useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { importUsers, type UserImportResult } from "@/lib/admin-api";
import { inputClass } from "@/components/settings/shared";
import { Button, Dialog, Field, InlineAlert } from "@/shared/ui";

const FORM_ID = "import-users-form";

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
    <Dialog
      open
      size="md"
      title={t("Import users")}
      closeLabel={t("Close")}
      closeTooltip={false}
      busy={submitting}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            {t("Close")}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            loading={submitting}
            disabled={!file}
            icon={<Upload aria-hidden size={14} />}
          >
            {submitting ? t("Importing…") : t("Import")}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="grid gap-3">
        <Field label={t("CSV file")} hint={t("Header: username,password,preset. Only ordinary user accounts can be imported.")}>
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
            className={inputClass}
          />
        </Field>

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        {result && (
          <div>
            <p className="text-sm font-medium text-foreground">
              {t("{{created}} created, {{failed}} failed", {
                created: result.created_count,
                failed: result.failed_count,
              })}
            </p>
            <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto text-xs text-muted-foreground">
              {result.results.map((row) => (
                <li key={`${row.row}-${row.username}`} className="flex items-start justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {t("Row {{row}}", { row: row.row })} · {row.username}
                  </span>
                  <span className={row.ok ? "shrink-0 text-success-foreground" : "shrink-0 text-destructive"}>
                    {row.ok ? t("Created") : row.error}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </Dialog>
  );
}
