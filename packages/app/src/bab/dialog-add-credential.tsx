import { Button } from "@opencode-ai/ui/button"
import { useDialog } from "@opencode-ai/ui/context/dialog"
import { Dialog } from "@opencode-ai/ui/dialog"
import { ProviderIcon } from "@opencode-ai/ui/provider-icon"
import { TextField } from "@opencode-ai/ui/text-field"
import { showToast } from "@opencode-ai/ui/toast"
import { createSignal, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { popularProviders, useProviders } from "@/hooks/use-providers"
import {
  addCredential,
  defaultLabel,
  iconIdForProvider,
  type ProviderID,
  redactApiKey,
  redactOAuth,
} from "./credentials"
import {
  completeOAuthFlow,
  finalizeChatgptPlusOAuth,
  provisionCredentialSession,
  startChatgptPlusOAuth,
  startOAuthFlow,
  type AuthBundle,
  type OAuthAuthorizeResult,
} from "./sanad-auth"

type Mode = "api-key" | "oauth"

const OAUTH_PROVIDERS = new Set(["chatgpt-plus", "github-copilot"])

function inferMode(providerId: string): Mode {
  return OAUTH_PROVIDERS.has(providerId) ? "oauth" : "api-key"
}

type Form = {
  provider: string
  label: string
  apiKey: string
  oauthJson: string
  // GitHub Copilot only: the deployment type prompt from the methods schema.
  deploymentType: "github.com" | "enterprise"
  enterpriseUrl: string
  err: Partial<Record<"provider" | "apiKey" | "oauthJson" | "enterpriseUrl", string>>
}

type OAuthFlowState =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "waiting"; authorize: OAuthAuthorizeResult }
  | { phase: "paste-url"; authUrl: string; codeVerifier: string; state: string; pastedUrl: string }
  | { phase: "error"; message: string }

function parseOAuthJson(raw: string): { ok: true; bundle: { access: string; refresh: string; expires: number; accountId?: string } } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    return { ok: false, error: `not valid JSON: ${(e as Error).message}` }
  }
  if (!parsed || typeof parsed !== "object") return { ok: false, error: "expected a JSON object" }
  const obj = parsed as Record<string, unknown>
  // Accept either { access, refresh, expires } at top level or under .oauth
  const inner = (obj.oauth && typeof obj.oauth === "object" ? (obj.oauth as Record<string, unknown>) : obj)
  const access = inner.access
  const refresh = inner.refresh
  const expires = inner.expires
  const accountId = inner.accountId
  if (typeof access !== "string" || access.length === 0) return { ok: false, error: "oauth.access (string) required" }
  if (typeof refresh !== "string" || refresh.length === 0) return { ok: false, error: "oauth.refresh (string) required" }
  if (typeof expires !== "number" || !Number.isFinite(expires)) return { ok: false, error: "oauth.expires (number) required" }
  if (accountId !== undefined && typeof accountId !== "string") return { ok: false, error: "oauth.accountId must be string when present" }
  return { ok: true, bundle: { access, refresh, expires, accountId } as { access: string; refresh: string; expires: number; accountId?: string } }
}

export function DialogAddCredential(props: { defaultProvider?: string }) {
  const dialog = useDialog()
  const providers = useProviders()
  const [submitting, setSubmitting] = createSignal(false)

  const [form, setForm] = createStore<Form>({
    provider: props.defaultProvider ?? "",
    label: "",
    apiKey: "",
    oauthJson: "",
    deploymentType: "github.com",
    enterpriseUrl: "",
    err: {},
  })

  const [oauthFlow, setOAuthFlow] = createSignal<OAuthFlowState>({ phase: "idle" })
  let pollAbort: AbortController | undefined

  const mode = (): Mode => (form.provider ? inferMode(form.provider) : "api-key")

  const close = () => {
    pollAbort?.abort()
    dialog.close()
  }

  const finishChatgptPlusOAuth = async (input: { code: string; codeVerifier: string; state: string }) => {
    const label = form.label.trim() || defaultLabel(form.provider as ProviderID, "oauth")
    const { id } = await finalizeChatgptPlusOAuth({
      code: input.code,
      code_verifier: input.codeVerifier,
      state: input.state,
      label,
    })
    addCredential({
      provider: form.provider as ProviderID,
      label,
      kind: "oauth",
      redactedPreview: "OAuth connected",
      activated: true,
      sanadSessionId: id,
    })
    showToast({
      variant: "success",
      title: `${label} connected`,
      description: `Routed through Sanad session ${id.slice(0, 12)}…`,
    })
    close()
  }

  const validate = (): boolean => {
    const errs: Form["err"] = {}
    if (!form.provider) errs.provider = "Pick a provider"
    if (mode() === "api-key" && !form.apiKey.trim()) errs.apiKey = "API key required"
    // OAuth providers don't validate via this path — they go through startOAuth().
    setForm("err", errs)
    return Object.keys(errs).length === 0
  }

  // Persist a credential after successfully obtaining the auth bundle (either
  // API-key path or OAuth path). Auto-activates recommended models so the
  // 5-tier router has options out of the box.
  const persistCredential = async (input: {
    bundle: AuthBundle
    redacted: string
    kind: "api-key" | "oauth"
    accountId?: string
    expiresAt?: number
  }) => {
    const { sessionId } = await provisionCredentialSession(input.bundle)
    const label = form.label.trim() || defaultLabel(form.provider as ProviderID, input.redacted)
    addCredential({
      provider: form.provider as ProviderID,
      label,
      kind: input.kind,
      redactedPreview: input.redacted,
      accountId: input.accountId,
      expiresAt: input.expiresAt,
      activated: true,
      sanadSessionId: sessionId,
    })
    showToast({
      variant: "success",
      title: `${label} connected`,
      description: `Routed through Sanad session ${sessionId.slice(0, 12)}…`,
    })
    close()
  }

  // Start the device flow for an OAuth provider via Sanad's M3.11 endpoints,
  // then poll the callback until success/failure.
  const startOAuth = async () => {
    if (form.provider === "chatgpt-plus") {
      setOAuthFlow({ phase: "starting" })
      try {
        const label = form.label.trim() || undefined
        const authorize = await startChatgptPlusOAuth(label)
        setOAuthFlow({
          phase: "paste-url",
          authUrl: authorize.auth_url,
          codeVerifier: authorize.code_verifier,
          state: authorize.state,
          pastedUrl: "",
        })
        try {
          window.open(authorize.auth_url, "_blank", "noopener,noreferrer")
        } catch {
          // popup blocked — user can open the URL manually in the dialog
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        setOAuthFlow({ phase: "error", message })
      }
      return
    }
    if (form.provider === "github-copilot" && form.deploymentType === "enterprise" && !form.enterpriseUrl.trim()) {
      setForm("err", "enterpriseUrl", "Enterprise URL is required")
      return
    }
    setOAuthFlow({ phase: "starting" })
    try {
      const inputs: Record<string, string> = {}
      if (form.provider === "github-copilot") {
        inputs.deploymentType = form.deploymentType
        if (form.deploymentType === "enterprise") {
          inputs.enterpriseUrl = form.enterpriseUrl.trim()
        }
      }
      const authorize = await startOAuthFlow(form.provider, 0, inputs)
      setOAuthFlow({ phase: "waiting", authorize })
      // Open the verification URL in a new tab so the user can sign in.
      try {
        window.open(authorize.url, "_blank", "noopener,noreferrer")
      } catch {
        // popup blocked — user can click the link in the dialog
      }
      pollAbort = new AbortController()
      const result = await completeOAuthFlow(form.provider, authorize.state).catch((err) => {
        if (pollAbort?.signal.aborted) return null
        throw err
      })
      if (!result || pollAbort?.signal.aborted) return
      if (result.type === "success") {
        await persistCredential({
          bundle: {
            provider: form.provider,
            oauth: {
              access: result.access,
              refresh: result.refresh,
              expires: result.expires,
              accountId: result.accountId,
            },
          },
          redacted: redactOAuth(result.access),
          kind: "oauth",
          accountId: result.accountId,
          expiresAt: result.expires,
        })
      } else if (result.type === "failed") {
        setOAuthFlow({ phase: "error", message: result.error })
      } else {
        setOAuthFlow({ phase: "error", message: "OAuth still pending — try again" })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setOAuthFlow({ phase: "error", message })
    }
  }

  const submit = async (e: Event) => {
    e.preventDefault()
    if (submitting()) return
    // OAuth providers use the startOAuth button instead of form submit.
    if (mode() === "oauth") {
      const flow = oauthFlow()
      if (flow.phase === "paste-url") {
        setSubmitting(true)
        try {
          let parsed: URL
          try {
            parsed = new URL(flow.pastedUrl.trim())
          } catch {
            throw new Error("Paste a valid URL from the authorization page")
          }
          const code = parsed.searchParams.get("code")
          const returnedState = parsed.searchParams.get("state")
          if (!code) throw new Error("The pasted URL is missing the code parameter")
          if (!returnedState) throw new Error("The pasted URL is missing the state parameter")
          if (returnedState !== flow.state) throw new Error("State mismatch. Restart authorization and try again")
          await finishChatgptPlusOAuth({ code, codeVerifier: flow.codeVerifier, state: flow.state })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          setOAuthFlow({ ...flow, phase: "error", message })
        } finally {
          setSubmitting(false)
        }
        return
      }
      void startOAuth()
      return
    }
    if (!validate()) return
    setSubmitting(true)
    try {
      // API-key path only — OAuth path returned earlier via startOAuth().
      const apiKey = form.apiKey.trim()
      await persistCredential({
        bundle: { provider: form.provider, apiKey },
        redacted: redactApiKey(apiKey),
        kind: "api-key",
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      showToast({ variant: "error", title: "Connect failed", description: msg })
    } finally {
      setSubmitting(false)
    }
  }

  // If a default provider was passed (operator clicked "Connect" on a specific
  // provider), skip the picker grid and jump straight to the form for that
  // provider. They can still hit "Change" to go back to the picker.
  const [showPicker, setShowPicker] = createSignal(!props.defaultProvider)

  const popular = () => {
    // Surface OAuth-only providers (chatgpt-plus) at the top even though
    // they're not in models.dev's catalog. Display name is "ChatGPT" — the
    // internal id stays `chatgpt-plus` for Sanad amana compat, but the OAuth
    // flow works on any paid plan (not just Plus).
    const synthetic: Array<{ id: string; name: string }> = [
      { id: "chatgpt-plus", name: "ChatGPT" },
    ]
    const head = [
      ...synthetic,
      ...popularProviders
        .map((id) => providers.all().find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => !!p),
    ]
    const headIds = new Set(head.map((h) => h.id))
    const tail = providers.all().filter((p) => !headIds.has(p.id)).slice(0, 8)
    return [...head, ...tail]
  }

  const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
    "chatgpt-plus": "ChatGPT",
  }

  const selectedProviderEntry = () =>
    providers.all().find((p) => p.id === form.provider) ??
    (form.provider in PROVIDER_DISPLAY_NAMES ? { id: form.provider, name: PROVIDER_DISPLAY_NAMES[form.provider] } : undefined)

  const iconIdFor = (providerId: string) => (providerId === "chatgpt-plus" ? "openai" : providerId)

  return (
    <Dialog title="Add credential" transition>
      <form onSubmit={submit} class="flex flex-col gap-5 px-5 pb-5 max-w-[28rem] max-h-[80vh] overflow-y-auto">
        <p class="text-13-regular text-text-base">
          Each credential gets its own Sanad session. Add multiple credentials per provider to route between accounts (e.g. two GitHub Copilot accounts, two OpenAI subscriptions).
        </p>

        <Show when={showPicker()}>
          <div class="flex flex-col gap-2">
            <label class="text-12-medium text-text-weak">Provider</label>
            <div class="grid grid-cols-2 gap-2">
              {popular().map((p) => (
                <button
                  type="button"
                  onClick={() => {
                    setForm({ provider: p.id, err: { ...form.err, provider: undefined } })
                    setShowPicker(false)
                  }}
                  class={`flex items-center gap-2 px-3 py-2 rounded text-13-regular border ${
                    form.provider === p.id
                      ? "border-strong-base text-text-strong"
                      : "border-weak-base text-text-base hover:border-strong-base"
                  }`}
                >
                  <ProviderIcon id={iconIdFor(p.id)} class="size-4 shrink-0 icon-base" />
                  <span class="truncate">{p.name}</span>
                </button>
              ))}
            </div>
            <Show when={form.err.provider}>
              <span class="text-12-regular text-text-error">{form.err.provider}</span>
            </Show>
          </div>
        </Show>

        <Show when={!showPicker() && form.provider}>
          <div class="flex items-center justify-between rounded border border-weak-base px-3 py-2">
            <div class="flex items-center gap-3 min-w-0">
              <ProviderIcon id={iconIdFor(form.provider)} class="size-5 shrink-0 icon-strong-base" />
              <span class="text-14-medium text-text-strong truncate">
                {selectedProviderEntry()?.name ?? form.provider}
              </span>
            </div>
            <Button type="button" size="small" variant="ghost" onClick={() => setShowPicker(true)}>
              Change
            </Button>
          </div>
        </Show>

        <Show when={form.provider}>
          <TextField
            label="Label (optional)"
            placeholder={defaultLabel(form.provider as ProviderID, "abc1")}
            value={form.label}
            onChange={(v: string) => setForm("label", v)}
          />
        </Show>

        <Show when={mode() === "api-key" && form.provider}>
          <TextField
            label="API key"
            placeholder="sk-…"
            value={form.apiKey}
            onChange={(v: string) => setForm({ apiKey: v, err: { ...form.err, apiKey: undefined } })}
            validationState={form.err.apiKey ? "invalid" : undefined}
            error={form.err.apiKey}
          />
        </Show>

        <Show when={mode() === "oauth" && form.provider && oauthFlow().phase === "idle"}>
          <Show when={form.provider === "github-copilot"}>
            <div class="flex flex-col gap-2">
              <label class="text-12-medium text-text-weak">GitHub deployment</label>
              <div class="grid grid-cols-2 gap-2">
                {(["github.com", "enterprise"] as const).map((d) => (
                  <button
                    type="button"
                    onClick={() => setForm("deploymentType", d)}
                    class={`flex flex-col items-start gap-0.5 px-3 py-2 rounded text-13-regular border ${
                      form.deploymentType === d
                        ? "border-strong-base text-text-strong"
                        : "border-weak-base text-text-base hover:border-strong-base"
                    }`}
                  >
                    <span class="text-13-medium">{d === "github.com" ? "GitHub.com" : "GitHub Enterprise"}</span>
                    <span class="text-11-regular text-text-weak">
                      {d === "github.com" ? "Public" : "Data residency or self-hosted"}
                    </span>
                  </button>
                ))}
              </div>
              <Show when={form.deploymentType === "enterprise"}>
                <TextField
                  label="Enterprise URL or domain"
                  placeholder="company.ghe.com"
                  value={form.enterpriseUrl}
                  onChange={(v: string) =>
                    setForm({ enterpriseUrl: v, err: { ...form.err, enterpriseUrl: undefined } })
                  }
                  validationState={form.err.enterpriseUrl ? "invalid" : undefined}
                  error={form.err.enterpriseUrl}
                />
              </Show>
            </div>
          </Show>
          <p class="text-12-regular text-text-weak">
            {form.provider === "chatgpt-plus"
              ? "We'll open ChatGPT in a new tab. After you authorize, paste the final URL here to finish connecting."
              : "Sign in with your subscription. We'll open the verification page in a new tab; come back here when you've authorized."}
          </p>
        </Show>

        <Show when={oauthFlow().phase === "starting"}>
          <div class="rounded border border-weak-base px-3 py-3 text-13-regular text-text-base">
            Starting authorization…
          </div>
        </Show>

        <Show when={oauthFlow().phase === "waiting"}>
          {(() => {
            const f = oauthFlow()
            if (f.phase !== "waiting") return null
            // Device-flow style: instructions includes "Enter code: XXXX-YYYY" — show the code prominently.
            // PKCE / browser-redirect style: no code, just "Complete authorization in your browser tab".
            const codeMatch = /^Enter code:\s*(.+)$/i.exec(f.authorize.instructions)
            const userCode = codeMatch?.[1]?.trim()
            return (
              <div class="rounded border border-strong-base px-3 py-3 flex flex-col gap-3">
                <Show when={userCode} fallback={
                  <div class="text-13-regular text-text-base">
                    {f.authorize.instructions} If the new tab didn't open,{" "}
                    <a
                      href={f.authorize.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="text-text-strong underline"
                    >
                      open it manually
                    </a>.
                  </div>
                }>
                  <>
                    <div class="text-13-regular text-text-base">
                      Visit{" "}
                      <a
                        href={f.authorize.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-text-strong underline"
                      >
                        {f.authorize.url}
                      </a>{" "}
                      and enter:
                    </div>
                    <div class="text-18-mono text-text-strong tracking-wider px-3 py-2 bg-background-base rounded border border-weak-base text-center select-all">
                      {userCode}
                    </div>
                  </>
                </Show>
                <div class="text-12-regular text-text-weak flex items-center gap-2">
                  <span class="inline-block size-2 rounded-full bg-text-weak animate-pulse" />
                  Waiting for authorization…
                </div>
              </div>
            )
          })()}
        </Show>

        <Show when={oauthFlow().phase === "paste-url"}>
          {(() => {
            const f = oauthFlow()
            if (f.phase !== "paste-url") return null
            return (
              <div class="rounded border border-strong-base px-3 py-3 flex flex-col gap-3">
                <div class="text-13-regular text-text-base">
                  Authorize in the new tab, then paste the final URL here. If the new tab did not open, {" "}
                  <a href={f.authUrl} target="_blank" rel="noopener noreferrer" class="text-text-strong underline">
                    open ChatGPT manually
                  </a>.
                </div>
                <TextField
                  label="Paste the URL after authorization (the page that says 'localhost refused to connect')"
                  placeholder="http://localhost:1455/callback?code=...&state=..."
                  value={f.pastedUrl}
                  onChange={(v: string) => setOAuthFlow({ ...f, pastedUrl: v })}
                />
              </div>
            )
          })()}
        </Show>

        <Show when={oauthFlow().phase === "error"}>
          {(() => {
            const f = oauthFlow()
            if (f.phase !== "error") return null
            return (
              <div class="rounded border border-weak-base px-3 py-3 text-12-regular text-text-error">
                {f.message}
              </div>
            )
          })()}
        </Show>

        <div class="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={close} disabled={submitting()}>
            Cancel
          </Button>
          <Show when={mode() === "api-key"}>
            <Button type="submit" variant="primary" disabled={submitting() || !form.provider}>
              {submitting() ? "Connecting…" : "Connect"}
            </Button>
          </Show>
          <Show when={mode() === "oauth" && (oauthFlow().phase === "idle" || oauthFlow().phase === "error")}>
            <Button
              type="button"
              variant="primary"
              disabled={!form.provider}
              onClick={() => void startOAuth()}
            >
              {oauthFlow().phase === "error" ? "Try again" : form.provider === "chatgpt-plus" ? "Add" : "Sign in"}
            </Button>
          </Show>
          <Show when={mode() === "oauth" && oauthFlow().phase === "paste-url"}>
            <Button type="submit" variant="primary" disabled={submitting()}>
              {submitting() ? "Finishing…" : "Finish add"}
            </Button>
          </Show>
        </div>
      </form>
    </Dialog>
  )
}
