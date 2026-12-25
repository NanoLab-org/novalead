"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export interface ConfirmRow {
  label: string;
  value: string;
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  rows: ConfirmRow[];
  confirmLabel: string;
  cancelLabel: string;
  /** Disables both actions and swaps the confirm label while the request runs. */
  loading?: boolean;
  loadingLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Modal that asks the user to review what they typed before it is sent.
 *
 * Rendered in a portal so no parent's overflow or transform can clip it.
 * Escape and a backdrop click cancel (never while a request is in flight),
 * focus moves to the confirm button on open and returns where it was on close,
 * and the page behind is locked from scrolling.
 */
export default function ConfirmDialog({
  open,
  title,
  subtitle,
  rows,
  confirmLabel,
  cancelLabel,
  loading = false,
  loadingLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previouslyFocused.current = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus();

    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !loading) onCancel();
    }
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
      previouslyFocused.current?.focus();
    };
  }, [open, loading, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label={cancelLabel}
        tabIndex={-1}
        onClick={() => !loading && onCancel()}
        className="absolute inset-0 h-full w-full cursor-default bg-black/60"
      />

      <div className="relative z-10 flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-surface shadow-card">
        <div className="border-b border-black/10 px-6 py-5">
          <h3 id="confirm-dialog-title" className="text-lg font-bold text-graphite">
            {title}
          </h3>
          {subtitle && <p className="mt-1 text-sm text-faded">{subtitle}</p>}
        </div>

        <dl className="flex-1 overflow-y-auto px-6 py-4">
          {rows.map((r) => (
            <div key={r.label} className="border-b border-black/5 py-2.5 last:border-0">
              <dt className="text-xs font-semibold uppercase tracking-wide text-faint">
                {r.label}
              </dt>
              <dd className="mt-0.5 text-sm whitespace-pre-wrap break-words text-graphite">
                {r.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex gap-3 border-t border-black/10 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="flex-1 rounded-lg border border-black/15 px-4 py-2.5 font-semibold text-strong transition-colors hover:bg-black/[0.03] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="flex-1 rounded-lg bg-primary px-4 py-2.5 font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading ? (loadingLabel ?? confirmLabel) : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
