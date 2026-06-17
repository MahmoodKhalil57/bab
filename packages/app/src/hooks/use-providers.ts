import { useGlobalSync } from "@/context/global-sync"
import { decode64 } from "@/utils/base64"
import { useParams } from "@solidjs/router"
import { createMemo } from "solid-js"
import { credentialsSignal, modelCatalogProviderFor } from "@/bab/credentials"

export const popularProviders = [
  "opencode",
  "opencode-go",
  "anthropic",
  "github-copilot",
  "openai",
  "google",
  "openrouter",
  "vercel",
]
const popularProviderSet = new Set(popularProviders)

// Bāb-side: Sanad doesn't track server-wide auth registry (auth is per-session,
// per M3.6) — so the standard `connected` field comes back empty. Treat any
// provider that has at least one activated credential in Bāb's pool as
// "connected" so its models appear in the Models panel + composer picker.
//
// Plus: opencode-zen + opencode-go are always shown — they're opencode-curated
// free/cheap providers that operator can browse + activate without first
// connecting an account (mirrors upstream's UX).
const ALWAYS_CONNECTED_PROVIDERS = new Set(["opencode", "opencode-go"])

function babConnectedProviderIds(): Set<string> {
  const ids = new Set<string>(ALWAYS_CONNECTED_PROVIDERS)
  for (const c of credentialsSignal()) {
    if (!c.activated) continue
    ids.add(c.provider)
    // OAuth-only providers like chatgpt-plus borrow the openai catalog.
    const mapped = modelCatalogProviderFor(c.provider)
    if (mapped !== c.provider) ids.add(mapped)
  }
  return ids
}

export function useProviders() {
  const globalSync = useGlobalSync()
  const params = useParams()
  const dir = createMemo(() => decode64(params.dir) ?? "")
  const providers = () => {
    if (dir()) {
      const [projectStore] = globalSync.child(dir())
      if (projectStore.provider_ready) return projectStore.provider
    }
    return globalSync.data.provider
  }
  return {
    all: () => providers().all,
    default: () => providers().default,
    popular: () => providers().all.filter((p) => popularProviderSet.has(p.id)),
    connected: () => {
      const fromServer = new Set(providers().connected)
      const fromBab = babConnectedProviderIds()
      return providers().all.filter((p) => fromServer.has(p.id) || fromBab.has(p.id))
    },
    paid: () => {
      const fromServer = new Set(providers().connected)
      const fromBab = babConnectedProviderIds()
      return providers().all.filter((p) => {
        const isConnected = fromServer.has(p.id) || fromBab.has(p.id)
        if (!isConnected) return false
        return p.id !== "opencode" || Object.values(p.models).some((m) => m.cost?.input)
      })
    },
  }
}
