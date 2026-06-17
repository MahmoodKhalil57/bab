import { createResource, createSignal, For, Show } from "solid-js"
import { apiFetch, useAuth } from "../auth/auth-context"

const MODES = ["smart", "smart-fast", "cheap", "cheap-fast", "auto"] as const
type Mode = (typeof MODES)[number]

type Credential = {
  id: string
  label: string
  provider: string
  active_modes: Mode[] | "all"
  paused: boolean
}

export function Settings() {
  const auth = useAuth()
  const [creds, { refetch }] = createResource(async () => {
    const res = await apiFetch(auth, "/credentials")
    if (!res.ok) return []
    return (await res.json()) as Credential[]
  })
  const [updating, setUpdating] = createSignal<string | null>(null)

  const toggleCell = async (cred: Credential, mode: Mode) => {
    setUpdating(`${cred.id}:${mode}`)
    const cur = cred.active_modes === "all" ? [...MODES] : cred.active_modes
    const next = cur.includes(mode) ? cur.filter((m) => m !== mode) : [...cur, mode]

    await apiFetch(auth, `/credentials/${cred.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ active_modes: next }),
    })

    setUpdating(null)
    void refetch()
  }

  const isActive = (cred: Credential, mode: Mode) =>
    cred.active_modes === "all" || cred.active_modes.includes(mode)

  return (
    <div class="mx-auto max-w-[1200px] px-6 py-12 md:px-10">
      <header class="mb-10">
        <p class="mb-3 font-mono text-[11px] uppercase tracking-[0.25em] text-accent">§ Settings</p>
        <h1 class="font-display text-[2.5rem] font-light leading-tight">Activation matrix</h1>
        <p class="mt-3 max-w-[60ch] text-[14px] text-muted-foreground">
          Pick which accounts can serve which router modes. Empty rows = account never used. Empty columns for
          a mode = router falls back to all eligible accounts (with a notice).
        </p>
      </header>

      <Show when={creds()} fallback={<p class="font-mono text-[12px]">Loading...</p>}>
        <div class="overflow-x-auto rounded-md border border-border">
          <table class="w-full text-[13px]">
            <thead class="bg-muted/30">
              <tr>
                <th class="p-3 text-left font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                  Account
                </th>
                <For each={MODES}>
                  {(m) => (
                    <th class="p-3 text-center font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                      {m}
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={creds() ?? []}>
                {(cred) => (
                  <tr class="border-t border-border">
                    <td class="p-3">
                      <div class="font-medium">{cred.label}</div>
                      <div class="mt-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
                        {cred.provider}
                      </div>
                    </td>
                    <For each={MODES}>
                      {(m) => (
                        <td class="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={isActive(cred, m)}
                            onChange={() => void toggleCell(cred, m)}
                            disabled={updating() === `${cred.id}:${m}`}
                            class="h-6 w-6 cursor-pointer rounded-sm border border-border accent-[var(--color-accent)] disabled:cursor-wait"
                            aria-label={`${isActive(cred, m) ? "Deactivate" : "Activate"} ${cred.label} for ${m}`}
                          />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </div>
  )
}
