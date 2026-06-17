// Bāb credential pool — multi-account per provider, persisted to localStorage.
//
// Architectural note (M6.5.1): the upstream opencode server stores ONE credential
// per provider as global state. Sanad (M3.6) instead stores credentials per-session
// (one bundle per session, written via `PUT /auth/:sessionId`). Bāb's multi-account
// model leans on the Sanad pattern: each Bāb credential corresponds to a dedicated
// Sanad session; the pool here is the client-side index of those sessions.
//
// Raw secrets NEVER live in localStorage — only redacted previews + metadata.
// The raw bundle is PUT to its session and stays there.

import { createSignal } from "solid-js"

export type ProviderID =
  | "anthropic"
  | "openai"
  | "github-copilot"
  | "chatgpt-plus"
  | "google"
  | "openrouter"
  | (string & {}) // allow any other provider id from models.dev

export type CredentialKind = "api-key" | "oauth"

// Display metadata for OAuth-only providers that aren't in models.dev's
// catalog. Bāb surfaces them as discoverable rows + maps their model catalog
// onto a real models.dev provider id when activating models.
export const SYNTHETIC_PROVIDER_META: Record<
  string,
  { name: string; description?: string; iconId: string; modelCatalogProvider: ProviderID }
> = {
  "chatgpt-plus": {
    name: "ChatGPT",
    description: "Sign in with your ChatGPT account",
    iconId: "openai",
    // Model catalog comes from openai's models.dev entry; the auth bundle is
    // an OAuth bundle (subscription) instead of an API key.
    modelCatalogProvider: "openai",
  },
}

export function displayNameForProvider(providerId: string, fallback?: string): string {
  return SYNTHETIC_PROVIDER_META[providerId]?.name ?? fallback ?? providerId
}

export function iconIdForProvider(providerId: string): string {
  return SYNTHETIC_PROVIDER_META[providerId]?.iconId ?? providerId
}

export function modelCatalogProviderFor(providerId: string): string {
  return SYNTHETIC_PROVIDER_META[providerId]?.modelCatalogProvider ?? providerId
}

export type Credential = {
  id: string
  provider: ProviderID
  label: string
  kind: CredentialKind
  redactedPreview: string
  accountId?: string
  expiresAt?: number
  activated: boolean
  sanadSessionId?: string
  cooldownUntil?: number
  lastUsedAt?: number
  createdAt: number
  // [Deprecated as of M6.5.3.3] Legacy explicit-allow list. Models panel now
  // uses `useModels.visible()` (upstream context) for the global default, with
  // `disabledModels` below as a per-credential opt-out override. Field kept on
  // the type for back-compat with old localStorage records but not read.
  activatedModels?: string[]
  // Per-credential opt-out: model IDs the operator has explicitly disabled for
  // THIS credential. Effective visibility = global useModels.visible() AND
  // !disabledModels.includes(modelId). Empty / undefined = inherit global.
  disabledModels?: string[]
  // Per-credential quota snapshot. Populated lazily from Sanad's future
  // `GET /session/:id/quota` endpoint (M3.12) which calls each provider's
  // quota API (Copilot subscription, ChatGPT message-limit, OpenAI usage,
  // Anthropic org info). undefined = unknown / not yet fetched. The router
  // (M6.5.6) will use this to avoid near-limit credentials when picking among
  // tier-equivalent options.
  quota?: {
    fetchedAt: number
    label?: string // e.g. "Pro · 1.2k / 5k requests this month"
    percentRemaining?: number // 0..1; 0 = exhausted, 1 = fresh
    resetAt?: number // unix ms when window resets, if known
  }
}

// A specific (credential × model) row in the activated set.
export type ActivatedModel = {
  credentialId: string
  modelId: string
}

// "Intent" passed to the router. Either a tier (auto-resolves to a concrete
// tier first, then to a specific model) or a pinned model+account chosen
// explicitly from the picker.
export type SendIntent =
  | { kind: "tier"; tier: Tier }
  | { kind: "pinned"; credentialId: string; modelId: string }

const STORAGE_KEY = "bab.credentials.v1"

function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

export function redactApiKey(key: string): string {
  if (!key) return ""
  const trimmed = key.trim()
  if (trimmed.length <= 10) return trimmed.slice(0, 2) + "…"
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`
}

export function redactOAuth(access: string): string {
  if (!access) return ""
  if (access.length <= 8) return "oauth:…"
  return `oauth:${access.slice(0, 4)}…${access.slice(-4)}`
}

export function defaultLabel(provider: ProviderID, redactedPreview: string): string {
  const suffix = redactedPreview.match(/([A-Za-z0-9]{3,4})$/)?.[1] ?? "new"
  return `${provider}-${suffix.toLowerCase()}`
}

function read(): Credential[] {
  if (typeof localStorage === "undefined") return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((c): c is Credential => {
      return (
        !!c &&
        typeof c === "object" &&
        typeof (c as Credential).id === "string" &&
        typeof (c as Credential).provider === "string" &&
        typeof (c as Credential).label === "string" &&
        typeof (c as Credential).redactedPreview === "string"
      )
    })
  } catch {
    return []
  }
}

function write(list: Credential[]): void {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // localStorage may be full or disabled — fail silently; pool is best-effort persistent.
  }
}

const [credentials, setCredentialsSignal] = createSignal<Credential[]>(read())

export function listCredentials(): Credential[] {
  return credentials()
}

export const credentialsSignal = credentials

function persist(next: Credential[]): void {
  setCredentialsSignal(next)
  write(next)
}

export function addCredential(input: Omit<Credential, "id" | "createdAt"> & Partial<Pick<Credential, "id" | "createdAt">>): Credential {
  const created: Credential = {
    id: input.id ?? uuid(),
    createdAt: input.createdAt ?? Date.now(),
    ...input,
  }
  persist([...listCredentials(), created])
  return created
}

export function removeCredential(id: string): void {
  persist(listCredentials().filter((c) => c.id !== id))
}

export function updateCredential(id: string, patch: Partial<Credential>): void {
  persist(listCredentials().map((c) => (c.id === id ? { ...c, ...patch } : c)))
}

export function setActivated(id: string, activated: boolean): void {
  updateCredential(id, { activated })
}

export function markUsed(id: string): void {
  updateCredential(id, { lastUsedAt: Date.now() })
}

export function setCooldown(id: string, durationMs = 5 * 60 * 1000): void {
  updateCredential(id, { cooldownUntil: Date.now() + durationMs })
}

export function clearCooldown(id: string): void {
  updateCredential(id, { cooldownUntil: undefined })
}

// Provider-priority per tier — ranked list of providers to try for each tier.
// Defaults are coarse; M6.5.2 (5-tier switcher port) refines this with model-level
// data from models.dev (cost, speed, reasoning support).
export const tierProviderPriority: Record<string, ProviderID[]> = {
  cheap: ["github-copilot", "openai", "chatgpt-plus", "anthropic"],
  "cheap-fast": ["github-copilot", "chatgpt-plus", "openai", "anthropic"],
  smart: ["anthropic", "openai", "chatgpt-plus", "github-copilot"],
  "smart-fast": ["anthropic", "openai", "chatgpt-plus", "github-copilot"],
}

export type ConcreteTier = "cheap" | "cheap-fast" | "smart" | "smart-fast"
export type Tier = ConcreteTier | "auto"

// pickCredential — choose the best activated credential for a given concrete tier.
// Round-robin (LRU on lastUsedAt) when multiple credentials of the chosen provider
// are activated. Cooldown'd credentials are skipped.
export function pickCredential(tier: ConcreteTier, pool: Credential[] = listCredentials()): Credential | null {
  const now = Date.now()
  const priority = tierProviderPriority[tier] ?? ["anthropic", "openai", "github-copilot", "chatgpt-plus"]
  for (const provider of priority) {
    const candidates = pool.filter(
      (c) =>
        c.provider === provider &&
        c.activated &&
        (c.cooldownUntil === undefined || c.cooldownUntil <= now),
    )
    if (candidates.length === 0) continue
    candidates.sort((a, b) => (a.lastUsedAt ?? 0) - (b.lastUsedAt ?? 0))
    return candidates[0]!
  }
  // Fallback: any activated credential not in cooldown, regardless of priority list
  // (handles providers outside the tier mapping like google, openrouter).
  const fallback = pool
    .filter((c) => c.activated && (c.cooldownUntil === undefined || c.cooldownUntil <= now))
    .sort((a, b) => (a.lastUsedAt ?? 0) - (b.lastUsedAt ?? 0))
  return fallback[0] ?? null
}

export function credentialsByProvider(): Record<string, Credential[]> {
  const groups: Record<string, Credential[]> = {}
  for (const c of listCredentials()) {
    ;(groups[c.provider] ??= []).push(c)
  }
  return groups
}

// ---------- Model attribute scoring (router policy) ----------
//
// Operator framing (2026-04-27): the router doesn't prefer paid over free as
// a category — it evaluates four model properties and picks whatever scores
// best for the active tier mode:
//
//   quality  — frontier reasoning capability (smart-tier prompts care most)
//   speed    — tokens/sec at inference time (fast-tier prompts care most)
//   limits   — context window + rate-limit headroom (long-form / heavy use)
//   safety   — privacy posture (private API-key on isolated infra > shared
//              free hosting that may log prompts)
//
// A high-quality fast safe free model would beat a slow paid model with weak
// privacy. The free/paid distinction only shows up indirectly: free providers
// typically score lower on safety + limits because of how they're hosted.
//
// Pinned intent (user explicitly picked a model+account) bypasses scoring.
// Tier intent (auto / cheap / smart / etc.) runs the score function.

export type ModelAttributes = {
  quality: number // 0..1
  speed: number // 0..1
  limits: number // 0..1
  safety: number // 0..1
}

export type TierWeights = Record<keyof ModelAttributes, number>

// Per-tier weights — sum to 1, but the router doesn't strictly need that.
// Refined empirically over time as Bāb gets calibration data.
export const TIER_WEIGHTS: Record<ConcreteTier, TierWeights> = {
  smart: { quality: 0.55, speed: 0.05, limits: 0.2, safety: 0.2 },
  "smart-fast": { quality: 0.35, speed: 0.3, limits: 0.15, safety: 0.2 },
  cheap: { quality: 0.15, speed: 0.1, limits: 0.4, safety: 0.35 },
  "cheap-fast": { quality: 0.1, speed: 0.45, limits: 0.25, safety: 0.2 },
}

const FREE_PROVIDER_IDS = new Set<string>(["opencode", "opencode-go"])

export function isFreeProvider(providerId: string): boolean {
  return FREE_PROVIDER_IDS.has(providerId)
}

// Estimate model attributes from id + provider. These are rough heuristics
// that get refined as models.dev metadata fills in (cost, context, modalities)
// and as Bāb collects usage telemetry. A model with known-good benchmarks
// should override the heuristic here when we have the data.
export function modelAttributes(providerId: string, modelId: string): ModelAttributes {
  const id = modelId.toLowerCase()
  const tier = classifyModel(modelId)

  // QUALITY — derived from classifyModel for now.
  const quality =
    tier === "smart" ? 0.95 : tier === "smart-fast" ? 0.7 : tier === "cheap-fast" ? 0.45 : 0.4

  // SPEED — model-name heuristic. *-mini, *-flash, *-nano, *-haiku are fast.
  let speed = 0.5
  if (/(mini|flash|nano|haiku|turbo)/.test(id)) speed = 0.85
  else if (/(opus|o1|o3)/.test(id)) speed = 0.3

  // LIMITS — assume paid APIs have generous limits, free providers don't.
  // (Quota field on the credential refines this in M6.5.6 once Sanad reports it.)
  const limits = isFreeProvider(providerId) ? 0.4 : 0.85

  // SAFETY — private API-key per-account on the provider's own infra is
  // higher-trust than shared free hosting. Reasonable defaults per provider:
  //   anthropic / openai / chatgpt-plus / github-copilot — 0.9 (paid API,
  //                                                        provider's own infra,
  //                                                        commercial agreement)
  //   opencode / opencode-go — 0.55 (curated, but shared infra)
  //   unknown                — 0.6  (don't penalize, don't reward)
  let safety = 0.6
  if (isFreeProvider(providerId)) safety = 0.55
  else if (
    providerId === "anthropic" ||
    providerId === "openai" ||
    providerId === "chatgpt-plus" ||
    providerId === "github-copilot"
  )
    safety = 0.9

  return { quality, speed, limits, safety }
}

export function tierScore(providerId: string, modelId: string, tier: ConcreteTier): number {
  const attrs = modelAttributes(providerId, modelId)
  const w = TIER_WEIGHTS[tier]
  return attrs.quality * w.quality + attrs.speed * w.speed + attrs.limits * w.limits + attrs.safety * w.safety
}

// ---------- Activated-model surface ----------

export function isModelActivated(credentialId: string, modelId: string): boolean {
  const cred = listCredentials().find((c) => c.id === credentialId)
  return !!cred?.activatedModels?.includes(modelId)
}

// Per-credential model override: returns true if this specific credential is
// explicitly opted out of serving this model (regardless of global visibility).
export function isModelDisabledForCredential(credentialId: string, modelId: string): boolean {
  const cred = listCredentials().find((c) => c.id === credentialId)
  return !!cred?.disabledModels?.includes(modelId)
}

export function setModelDisabledForCredential(credentialId: string, modelId: string, disabled: boolean): void {
  const cred = listCredentials().find((c) => c.id === credentialId)
  if (!cred) return
  const current = new Set(cred.disabledModels ?? [])
  if (disabled) current.add(modelId)
  else current.delete(modelId)
  updateCredential(credentialId, { disabledModels: [...current] })
}

export function activateModel(credentialId: string, modelId: string): void {
  const cred = listCredentials().find((c) => c.id === credentialId)
  if (!cred) return
  const next = new Set(cred.activatedModels ?? [])
  next.add(modelId)
  updateCredential(credentialId, { activatedModels: [...next] })
}

export function deactivateModel(credentialId: string, modelId: string): void {
  const cred = listCredentials().find((c) => c.id === credentialId)
  if (!cred) return
  updateCredential(credentialId, {
    activatedModels: (cred.activatedModels ?? []).filter((m) => m !== modelId),
  })
}

export function listActivatedModels(pool: Credential[] = listCredentials()): ActivatedModel[] {
  const out: ActivatedModel[] = []
  for (const c of pool) {
    if (!c.activated) continue
    for (const modelId of c.activatedModels ?? []) {
      out.push({ credentialId: c.id, modelId })
    }
  }
  return out
}

// Heuristic: classify a model into a coarse tier based on its id + cost.
// Used by the router when no model.dev metadata is available, and as a
// default mapping when auto-activating models on credential add.
//
// `cheap`       — small/cheap models (haiku, gpt-5-mini, etc.)
// `cheap-fast`  — fast cheap models for short turns
// `smart`       — frontier reasoning (claude sonnet/opus, gpt-5, etc.)
// `smart-fast`  — fast frontier (gpt-5-mini-style speed at frontier-ish quality)
//
// This mirrors the M6.1.2 / M6.1.3 spec but uses model IDs as the proxy when
// per-model metadata is incomplete.
export function classifyModel(modelId: string): ConcreteTier {
  const id = modelId.toLowerCase()
  if (id.includes("opus") || /claude-(?:sonnet|3-5-sonnet|sonnet-4|sonnet-4-6)/.test(id) || /^gpt-5(?!-mini|-nano)/.test(id) || id.includes("o1-pro") || id.includes("o3")) return "smart"
  if (id.includes("haiku") || id.includes("nano") || id.includes("flash-lite")) return "cheap-fast"
  if (id.includes("mini") || id.includes("flash") || id.includes("turbo")) return "smart-fast"
  if (id.includes("3-5-haiku") || id.includes("gpt-3.5") || id.includes("gemini-1.5") || /-(?:8b|7b|13b)/.test(id)) return "cheap"
  // Default: treat unknown frontier-ish names as smart-fast (good general default).
  return "smart-fast"
}

// Recommend a small set of models to auto-activate when a credential is first
// added. Picks one model per concrete tier from the provider's catalog so the
// 5-tier router has something to pick. Models the user doesn't want can be
// deactivated in the Models panel.
export function recommendDefaultModels(catalog: Array<{ id: string }>): string[] {
  const byTier: Partial<Record<ConcreteTier, string>> = {}
  for (const { id } of catalog) {
    const tier = classifyModel(id)
    if (!byTier[tier]) byTier[tier] = id
  }
  return Object.values(byTier).filter(Boolean) as string[]
}

// ---------- Router ----------

export type RouteResult = {
  credentialId: string
  modelId: string
  sanadSessionId: string
  resolvedTier?: ConcreteTier
}

// Route a send intent to a concrete (credential × model × session). Returns
// `null` if no usable activated row matches. Caller should surface a clear
// "activate a model first" UI in that case.
export function route(
  intent: SendIntent,
  options: { detectedShape?: "synthesis" | "list" | "conversational" } = {},
  pool: Credential[] = listCredentials(),
): RouteResult | null {
  const now = Date.now()
  if (intent.kind === "pinned") {
    const cred = pool.find((c) => c.id === intent.credentialId)
    if (!cred || !cred.activated) return null
    if (cred.cooldownUntil && cred.cooldownUntil > now) return null
    if (!cred.activatedModels?.includes(intent.modelId)) return null
    if (!cred.sanadSessionId) return null
    return {
      credentialId: cred.id,
      modelId: intent.modelId,
      sanadSessionId: cred.sanadSessionId,
    }
  }

  // Tier intent — resolve auto → concrete first (using detected shape if available).
  let concrete: ConcreteTier
  if (intent.tier === "auto") {
    concrete = resolveAutoTier(options.detectedShape)
  } else {
    concrete = intent.tier
  }

  // Score every viable (credential, model) candidate against the target tier
  // weights, tie-break by LRU on credential.lastUsedAt to spread load between
  // accounts of the same provider.
  const candidates: Array<{ cred: Credential; modelId: string; score: number }> = []
  for (const cred of pool) {
    if (!cred.activated) continue
    if (cred.cooldownUntil && cred.cooldownUntil > now) continue
    if (!cred.sanadSessionId) continue
    for (const modelId of cred.activatedModels ?? []) {
      candidates.push({
        cred,
        modelId,
        score: tierScore(cred.provider, modelId, concrete),
      })
    }
  }
  if (candidates.length === 0) return null

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return (a.cred.lastUsedAt ?? 0) - (b.cred.lastUsedAt ?? 0)
  })
  const choice = candidates[0]!
  return {
    credentialId: choice.cred.id,
    modelId: choice.modelId,
    sanadSessionId: choice.cred.sanadSessionId!,
    resolvedTier: concrete,
  }
}

// Mirror of Sanad's `detectPromptShape` heuristic — when shape isn't supplied,
// callers default to "synthesis" → smart, list/conversational → cheap-fast.
function resolveAutoTier(shape?: "synthesis" | "list" | "conversational"): ConcreteTier {
  if (shape === "synthesis") return "smart"
  if (shape === "list") return "cheap-fast"
  if (shape === "conversational") return "cheap-fast"
  // No shape detected — default to smart-fast as a safe middle.
  return "smart-fast"
}

// ---------- Bāb send-mode signal (tier vs pinned model) ----------

const MODE_STORAGE_KEY = "bab.send-mode.v1"

function readMode(): SendIntent {
  if (typeof localStorage === "undefined") return { kind: "tier", tier: "auto" }
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY)
    if (!raw) return { kind: "tier", tier: "auto" }
    const parsed = JSON.parse(raw) as SendIntent
    if (parsed.kind === "tier" && typeof parsed.tier === "string") return parsed
    if (parsed.kind === "pinned" && typeof parsed.credentialId === "string" && typeof parsed.modelId === "string") return parsed
  } catch {
    // fall through
  }
  return { kind: "tier", tier: "auto" }
}

const [sendMode, setSendModeSignal] = createSignal<SendIntent>(readMode())

export const sendModeSignal = sendMode

export function setSendMode(next: SendIntent): void {
  setSendModeSignal(next)
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // best effort
    }
  }
}

export const TIER_LABELS: Record<Tier, string> = {
  auto: "auto",
  cheap: "cheap",
  "cheap-fast": "cheap-fast",
  smart: "smart",
  "smart-fast": "smart-fast",
}

export const TIER_DESCRIPTIONS: Record<Tier, string> = {
  auto: "Pick automatically based on prompt shape",
  cheap: "Cheapest models, accept slower",
  "cheap-fast": "Fast and cheap — good for short turns",
  smart: "Best reasoning, accept higher cost",
  "smart-fast": "Fast frontier — balanced default",
}
