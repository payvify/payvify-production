"use client";

import React, { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

/**
 * A modal built on the native <dialog>: the browser traps focus inside it,
 * makes the page behind it inert, closes it with Escape and gives focus back
 * to the button that opened it.
 */
export function ModalDialog({
  open,
  title,
  description,
  onClose,
  children,
  tone = "default",
  busy = false,
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  tone?: "default" | "danger";
  /** While a request runs, Escape does not close the dialog (its answer is shown in it). */
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute("open", "");
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      className={`w-[calc(100%-2rem)] max-w-lg p-0 rounded-2xl bg-carbon-900 text-slate-200 shadow-2xl border backdrop:bg-black/70 backdrop:backdrop-blur-sm ${
        tone === "danger" ? "border-rose-500/45" : "border-slate-700"
      }`}
    >
      {open && (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-base font-bold text-white leading-snug">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Close"
              className="p-1.5 -m-1.5 rounded-lg text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          {description ? (
            <div id={descriptionId} className="text-sm text-slate-300 leading-relaxed space-y-2">
              {description}
            </div>
          ) : null}
          {children}
        </div>
      )}
    </dialog>
  );
}
