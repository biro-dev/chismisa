import { redirect } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { getSession } from "@/lib/session";
import { LoginForm } from "@/components/login-form";

export default async function LoginPage() {
  const session = await getSession();
  if (session) {
    redirect("/");
  }

  return (
    <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-ink p-4">
      {/* Subtle modern ambient glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-gossip/15 blur-[110px]"
      />

      <div className="relative z-10 w-full max-w-[400px]">
        <div className="rounded-3xl border border-hairline bg-surface/90 p-7 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-8">
          <div className="mb-7 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-gossip to-gossip-deep text-white shadow-lg shadow-gossip-deep/30">
              <MessageCircle className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink-text">
              Chismisa
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              Real-time anonymous group &amp; direct messaging.
            </p>
          </div>

          <LoginForm />

          <p className="mt-6 text-center text-xs leading-relaxed text-ink-muted">
            New here? Pick any username and an 8+ character password — your
            account is created automatically.
          </p>
        </div>
      </div>
    </div>
  );
}
