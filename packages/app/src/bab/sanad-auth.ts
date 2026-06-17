// Wrapper around Sanad's per-session auth (M3.6 contract):
//   POST /session       → returns { id, ... }
//   PUT  /auth/:id      → body { provider, apiKey } | { provider, oauth: { access, refresh, expires, accountId? } }
//
// The opencode-sdk's `provider.auth(...)` writes server-wide auth, which Sanad
// does not implement (auth is per-session). Bāb's multi-account flow lives on
// Sanad's per-session model: each Bāb credential gets its own session.

export type ApiKeyBundle = { provider: string; apiKey: string }
export type OAuthBundle = {
  provider: string
  oauth: { access: string; refresh: string; expires: number; accountId?: string }
}
export type AuthBundle = ApiKeyBundle | OAuthBundle

export type SanadAuthResult = {
  sessionId: string
}

export function getServerBaseUrl(): string {
  // entry.tsx's `getCurrentUrl` returns `http://${host}:${port}`; we read the
  // chosen server URL from localStorage if present (multi-server picker), else
  // fall back to the configured Sanad URL, then the dev default that already
  // matches Sanad (:4096).
  if (typeof localStorage !== "undefined") {
    const stored = localStorage.getItem("server.default-url")
    if (stored) return stored.replace(/\/+$/, "")
  }
  const configured = import.meta.env.VITE_SANAD_URL as string | undefined
  if (configured) return configured.replace(/\/+$/, "")
  if (typeof location !== "undefined" && import.meta.env.DEV) {
    const host = (import.meta.env.VITE_OPENCODE_SERVER_HOST as string | undefined) ?? "localhost"
    const port = (import.meta.env.VITE_OPENCODE_SERVER_PORT as string | undefined) ?? "4096"
    return `http://${host}:${port}`
  }
  return location.origin.replace(/\/+$/, "")
}

function getSanadHeaders(init?: HeadersInit): Headers {
  const headers = new Headers(init)
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("sanad_jwt") : null

  if (token) headers.set("Authorization", `Bearer ${token}`)

  return headers
}

export async function createSanadSession(opts: { from?: string } = {}): Promise<string> {
  const base = getServerBaseUrl()
  const res = await fetch(`${base}/session`, {
    method: "POST",
    headers: getSanadHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ ...(opts.from ? { from: opts.from } : {}) }),
  })
  if (!res.ok) throw new Error(`POST /session failed: ${res.status} ${res.statusText}`)
  const json = (await res.json()) as { id?: string }
  if (!json.id) throw new Error("POST /session returned no session id")
  return json.id
}

export async function attachAuthToSession(sessionId: string, bundle: AuthBundle): Promise<void> {
  const base = getServerBaseUrl()
  const res = await fetch(`${base}/auth/${encodeURIComponent(sessionId)}`, {
    method: "PUT",
    headers: getSanadHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(bundle),
  })
  if (!res.ok) {
    let detail = ""
    try {
      detail = await res.text()
    } catch {
      // ignore
    }
    throw new Error(`PUT /auth/${sessionId} failed: ${res.status} ${res.statusText} ${detail}`)
  }
}

export async function detachAuthFromSession(sessionId: string): Promise<void> {
  const base = getServerBaseUrl()
  await fetch(`${base}/auth/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers: getSanadHeaders(),
  }).catch(() => {
    // best effort — the credential is gone from Bāb either way
  })
}

// Convenience: create a fresh session and attach the bundle in one call.
export async function provisionCredentialSession(bundle: AuthBundle): Promise<SanadAuthResult> {
  const sessionId = await createSanadSession()
  try {
    await attachAuthToSession(sessionId, bundle)
  } catch (err) {
    // Roll back the empty session if auth-attach failed.
    await detachAuthFromSession(sessionId).catch(() => {})
    throw err
  }
  return { sessionId }
}

// ---- OAuth orchestration via Sanad (M3.11) ----

export type OAuthAuthorizeResult = {
  state: string
  url: string
  method: "auto" | "code"
  instructions: string
}

export type OAuthCallbackResult =
  | { type: "success"; refresh: string; access: string; expires: number; accountId?: string; enterpriseUrl?: string }
  | { type: "failed"; error: string }
  | { type: "pending" }

export type ChatgptPlusOAuthAuthorizeResult = {
  auth_url: string
  code_verifier: string
  state: string
}

export type ChatgptPlusOAuthFinalizeInput = {
  code: string
  code_verifier: string
  state: string
  label?: string
}

export async function startOAuthFlow(
  providerId: string,
  method: number,
  inputs: Record<string, string> = {},
): Promise<OAuthAuthorizeResult> {
  const base = getServerBaseUrl()
  const res = await fetch(`${base}/provider/${encodeURIComponent(providerId)}/oauth/authorize`, {
    method: "POST",
    headers: getSanadHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ method, inputs }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => "")
    throw new Error(`OAuth authorize failed: ${res.status} ${detail}`)
  }
  return (await res.json()) as OAuthAuthorizeResult
}

export async function completeOAuthFlow(
  providerId: string,
  state: string,
  code?: string,
): Promise<OAuthCallbackResult> {
  const base = getServerBaseUrl()
  const res = await fetch(`${base}/provider/${encodeURIComponent(providerId)}/oauth/callback`, {
    method: "POST",
    headers: getSanadHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ state, ...(code !== undefined ? { code } : {}) }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => "")
    throw new Error(`OAuth callback failed: ${res.status} ${detail}`)
  }
  return (await res.json()) as OAuthCallbackResult
}

export async function startChatgptPlusOAuth(label?: string): Promise<ChatgptPlusOAuthAuthorizeResult> {
  const base = getServerBaseUrl()
  const providerId = encodeURIComponent("chatgpt-plus")
  const res = await fetch(`${base}/provider/${providerId}/oauth/authorize`, {
    method: "POST",
    headers: getSanadHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ method: 0, ...(label ? { label } : {}) }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => "")
    throw new Error(`ChatGPT authorize failed: ${res.status} ${detail}`)
  }
  return (await res.json()) as ChatgptPlusOAuthAuthorizeResult
}

export async function finalizeChatgptPlusOAuth(input: ChatgptPlusOAuthFinalizeInput): Promise<{ id: string }> {
  const base = getServerBaseUrl()
  const providerId = encodeURIComponent("chatgpt-plus")
  const res = await fetch(`${base}/provider/${providerId}/oauth/finalize`, {
    method: "POST",
    headers: getSanadHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => "")
    throw new Error(`ChatGPT finalize failed: ${res.status} ${detail}`)
  }
  return (await res.json()) as { id: string }
}
