"use client";

import { useActionState, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Lock, User, Eye, EyeOff } from "lucide-react";
import { loginAction } from "@/lib/actions/auth";
import { Capacitor } from "@capacitor/core";
import { registerPush } from "@/lib/push";

export function LoginForm() {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(loginAction, undefined);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (state?.success) {
      if (Capacitor.isNativePlatform()) {
        registerPush().catch((err) =>
          console.error("Post-login push re-register error:", err)
        );
      }
      router.push("/");
    }
  }, [state, router]);

  return (
    <form action={formAction} className="space-y-4">
      {state?.error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          {state.error}
        </div>
      )}

      <div>
        <label
          htmlFor="username"
          className="mb-1.5 block text-xs font-medium text-ink-muted"
        >
          Username
        </label>
        <div className="relative">
          <User
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            spellCheck={false}
            required
            minLength={3}
            maxLength={20}
            placeholder="e.g. siomai_girl2000…"
            className="w-full rounded-xl border border-hairline bg-surface-raised py-3 pl-10 pr-4 text-sm text-ink-text placeholder:text-ink-muted/70 outline-none transition-colors focus:border-gossip focus:ring-2 focus:ring-gossip/25 sm:py-2.5"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="password"
          className="mb-1.5 block text-xs font-medium text-ink-muted"
        >
          Password
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            minLength={8}
            placeholder="At least 8 characters…"
            className="w-full rounded-xl border border-hairline bg-surface-raised py-3 pl-10 pr-12 text-sm text-ink-text placeholder:text-ink-muted/70 outline-none transition-colors focus:border-gossip focus:ring-2 focus:ring-gossip/25 sm:py-2.5"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            title={showPassword ? "Hide password" : "Show password"}
            className="compact absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-ink-muted transition-colors hover:text-ink-text"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gossip to-gossip-deep py-3 text-sm font-semibold text-white shadow-lg shadow-gossip-deep/25 transition-[opacity,filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span>{pending ? "Entering…" : "Continue to Chismisa"}</span>
        {!pending && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
      </button>
    </form>
  );
}
