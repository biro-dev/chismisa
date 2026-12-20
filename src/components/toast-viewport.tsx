"use client";

import { useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import {
  dismissToast,
  getToasts,
  subscribeToasts,
} from "@/lib/toast";

/**
 * Renders toasts returned by the shared toast store. Mounted once in the
 * root layout so toasts work on every page.
 */
export function ToastViewport() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className={`pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl animate-fade-in ${
            toast.type === "success"
              ? "border-emerald-500/30 bg-surface/95 text-ink-text"
              : "border-red-500/30 bg-surface/95 text-ink-text"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-500"
              aria-hidden="true"
            />
          ) : (
            <AlertCircle
              className="h-4 w-4 shrink-0 text-red-500"
              aria-hidden="true"
            />
          )}
          <span className="flex-1 font-medium">{toast.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="compact cursor-pointer rounded-full p-1 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-text"
            title="Dismiss"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
