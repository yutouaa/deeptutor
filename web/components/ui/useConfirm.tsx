"use client";

import { useCallback, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ConfirmDialog } from "./ConfirmDialog";

interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: "default" | "danger";
}

/**
 * `window.confirm` in the app's own dialog: `if (!(await confirm({…}))) return;`
 *
 * Render the returned dialog anywhere in the component. It goes to the document
 * body, because the phone drawer has a transform and would trap it.
 */
export function useConfirm(): [
  confirm: (request: ConfirmRequest) => Promise<boolean>,
  dialog: ReactNode,
] {
  const [request, setRequest] = useState<
    (ConfirmRequest & { answer: (confirmed: boolean) => void }) | null
  >(null);

  const confirm = useCallback(
    (next: ConfirmRequest) =>
      new Promise<boolean>((resolve) => setRequest({ ...next, answer: resolve })),
    [],
  );
  const settle = useCallback(
    (confirmed: boolean) => {
      request?.answer(confirmed);
      setRequest(null);
    },
    [request],
  );
  const cancel = useCallback(() => settle(false), [settle]);

  const dialog = request
    ? createPortal(
        <ConfirmDialog
          open
          title={request.title}
          confirmLabel={request.confirmLabel}
          tone={request.tone}
          onConfirm={() => settle(true)}
          onCancel={cancel}
        >
          {request.body}
        </ConfirmDialog>,
        document.body,
      )
    : null;
  return [confirm, dialog];
}
