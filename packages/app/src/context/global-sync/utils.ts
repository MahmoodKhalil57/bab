import type { Agent, Project, ProviderListResponse } from "@opencode-ai/sdk/v2/client"

export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function isAgent(input: unknown): input is Agent {
  if (!input || typeof input !== "object") return false
  const item = input as { name?: unknown; mode?: unknown }
  if (typeof item.name !== "string") return false
  return item.mode === "subagent" || item.mode === "primary" || item.mode === "all"
}

export function normalizeAgentList(input: unknown): Agent[] {
  if (Array.isArray(input)) return input.filter(isAgent)
  if (isAgent(input)) return [input]
  if (!input || typeof input !== "object") return []
  return Object.values(input).filter(isAgent)
}

export function normalizeProviderList(input: ProviderListResponse): ProviderListResponse {
  return {
    ...input,
    all: input.all.map((provider) => ({
      ...provider,
      models: Object.fromEntries(Object.entries(provider.models).filter(([, info]) => info.status !== "deprecated")),
    })),
  }
}

const MODELS_DEV_URL = "https://models.dev/api.json"
let modelsDevCache: ProviderListResponse | null = null

// Sanad (and other vanilla-opencode-protocol-compatible servers) may not implement
// `GET /provider`. Upstream opencode's *server* fetches the catalog from models.dev;
// we mirror that on the client when the server returns nothing, so the provider
// picker stays usable regardless of backend.
export async function fetchModelsDevCatalog(): Promise<ProviderListResponse> {
  if (modelsDevCache) return modelsDevCache
  const res = await fetch(MODELS_DEV_URL, { headers: { accept: "application/json" } })
  if (!res.ok) throw new Error(`models.dev returned ${res.status}`)
  const raw = (await res.json()) as Record<string, any>
  const all = Object.values(raw).map((p: any) => ({
    id: p.id,
    name: p.name,
    api: p.api,
    npm: p.npm,
    env: Array.isArray(p.env) ? p.env : [],
    models: p.models ?? {},
  }))
  modelsDevCache = { all, default: {}, connected: [] } as unknown as ProviderListResponse
  return modelsDevCache
}

export function isProviderListEmpty(input: ProviderListResponse | null | undefined): boolean {
  if (!input) return true
  if (!Array.isArray(input.all)) return true
  return input.all.length === 0
}

export function sanitizeProject(project: Project) {
  if (!project.icon?.url && !project.icon?.override) return project
  return {
    ...project,
    icon: {
      ...project.icon,
      url: undefined,
      override: undefined,
    },
  }
}
