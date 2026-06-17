import { Show, createSignal } from "solid-js"

const SANAD_URL = (import.meta.env.VITE_SANAD_URL as string | undefined) ?? "http://localhost:4096"

export default function Login() {
  const [error] = createSignal<string | null>(null)

  const startOAuth = (provider: "github" | "google") => {
    const returnTo = encodeURIComponent(`${window.location.origin}/auth/callback`)
    window.location.href = `${SANAD_URL}/auth/${provider}/start?return_to=${returnTo}`
  }

  return (
    <div class="min-h-screen flex items-center justify-center px-6">
      <div class="max-w-md w-full">
        <div class="text-center mb-12">
          <p class="font-mono text-[11px] uppercase tracking-[0.25em] text-accent mb-4">§ Welcome</p>
          <h1 class="font-display text-[2.5rem] leading-tight font-light mb-3">Sign in to Bāb</h1>
          <p class="text-muted-foreground text-[14px] leading-relaxed">
            Bring your own provider keys. Or use the operator&apos;s pool with a paid plan.
          </p>
        </div>

        <div class="space-y-3">
          <button
            onClick={() => startOAuth("github")}
            class="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-md border border-border bg-card hover:border-accent transition-colors font-mono text-[13px]"
          >
            <span aria-hidden>⊙</span>
            Continue with GitHub
          </button>
          <button
            onClick={() => startOAuth("google")}
            class="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-md border border-border bg-card hover:border-accent transition-colors font-mono text-[13px]"
          >
            <span aria-hidden>⊙</span>
            Continue with Google
          </button>
        </div>

        <Show when={error()}>
          <p class="mt-6 text-[12px] font-mono text-red-400 text-center">{error()}</p>
        </Show>

        <p class="mt-12 text-[11px] font-mono text-muted-foreground text-center leading-relaxed">
          By signing in, your provider keys (when you bring them) are stored encrypted in Sanad. Sanad&apos;s pooled
          keys are reserved for paid plans.
        </p>
      </div>
    </div>
  )
}
