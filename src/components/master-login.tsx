"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LogIn, ShieldAlert } from "lucide-react";
import { loginMasterAction } from "@/lib/actions/master-login";

/**
 * Unified master-key login. One field — no hints about which key does what.
 * The server decides the destination (admin vs analytics) and the client
 * routes there.
 */
export function MasterLogin() {
  const router = useRouter();
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await loginMasterAction(secret);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.destination === "analytics") {
        router.push("/chismis-analytics");
      } else {
        router.push("/chismis-admin");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-ink p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[26rem] w-[26rem] -translate-x-1/2 rounded-full bg-gossip/15 blur-[110px]"
      />
      <div className="relative z-10 w-full max-w-sm space-y-6 rounded-3xl border border-hairline bg-surface/90 p-8 shadow-2xl shadow-black/30 backdrop-blur-xl">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-gossip to-gossip-deep text-white shadow-lg shadow-gossip-deep/30">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-text">
            Master Key
          </h1>
          <p className="text-sm text-ink-muted">
            Enter your access key to open the admin or analytics console.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative">
            <input
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Enter master key…"
              autoFocus
              aria-label="Master key"
              className="w-full rounded-xl border border-hairline bg-surface-raised px-4 py-3 text-sm text-ink-text placeholder:text-ink-muted/70 outline-none transition-colors focus:border-gossip focus:ring-2 focus:ring-gossip/25"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !secret.trim()}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gossip to-gossip-deep py-3 text-sm font-semibold text-white shadow-lg shadow-gossip-deep/25 transition-[opacity,filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              "Verifying…"
            ) : (
              <>
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Unlock Console</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
