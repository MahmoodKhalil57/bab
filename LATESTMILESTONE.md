# LATESTMILESTONE — Bāb

**Read this BEFORE `plan/`.** The plan is the draft; this file is the authoritative record of what was actually completed and what should change next.

---

## Milestone 6.5.3.1 — ChatGPT Plus as a discoverable provider row (2026-04-27)

### What was completed

Operator pushed back on M6.5.3 with: "openai isnt allowing me to login with oauth" — the OpenAI row only offered API-key entry, no subscription login. The architectural reason: Sanad/opencode model `chatgpt-plus` as a *separate provider id* from `openai` (different bundle shape: oauth vs apiKey). But `chatgpt-plus` isn't in models.dev's catalog (it's an opencode-side concept), so it never appeared in Bāb's providers list.

- **Synthetic provider injection**: [`packages/app/src/bab/settings-credentials.tsx`](packages/app/src/bab/settings-credentials.tsx) now seeds the popular-providers list with a `SYNTHETIC_PROVIDERS` array (currently just chatgpt-plus, "Sign in with your ChatGPT subscription") that's shown alongside models.dev entries. The list is rendered using whichever entry exists — real models.dev entry preferred, synthetic fallback otherwise.
- **Icon mapping**: ChatGPT Plus reuses the `openai` icon since they're the same brand. Added `iconIdFor(providerId)` helper that maps `chatgpt-plus → openai`. Applied at all `<ProviderIcon>` call sites (settings panel rows, dialog provider grid, dialog selected-provider header).
- **Display name fallback**: when a provider isn't in `providers.all()` (e.g. chatgpt-plus), the dialog's `selectedProviderEntry()` now falls back to a `PROVIDER_DISPLAY_NAMES` lookup so the header bar reads "ChatGPT Plus" not "chatgpt-plus".
- **Dialog picker grid**: chatgpt-plus is also surfaced as a synthetic entry in the Add Credential dialog's provider grid (when no `defaultProvider` is set), so users can pick it from the grid path too.
- Cross-repo: Sanad shipped M3.11.1 (chatgpt-plus headless device flow + 3 tests, 47/47 passing, live-verified against real auth.openai.com).

### What was learned

- The `chatgpt-plus` vs `openai` provider-id split that came from M3.6 BYOK still pays off here: separate bundles (api-key vs oauth) means separate sessions in Sanad, which means separate credential entries in Bāb's pool — supporting "same person, two ChatGPT Plus accounts" cleanly. Surfacing it as a separate UI row is the right consumer abstraction even though under the hood it routes to OpenAI's models.
- Synthetic provider entries are a reasonable v0 — chatgpt-plus is one of a handful of opencode-specific provider ids (others: anthropic-pro/max if we add it later). Each one we add gets a short entry. If the list grows beyond ~3 we should formalize the pattern.

### Plan changes implied

- **chatgpt-plus model catalog**: when activated, ChatGPT Plus credentials need access to OpenAI's models for the activate-models flow. Currently the Models panel won't show models for chatgpt-plus credentials because there's no models.dev entry. M6.5.3.2: when rendering Models panel rows for a chatgpt-plus credential, fall back to OpenAI's catalog. ~20 LOC.
- **Anthropic Pro/Max** if we add it (Sanad M3.11.3): same synthetic-provider-row pattern.

### Pointer for next agent

OAuth UX is now consistent for github-copilot AND chatgpt-plus. Operator can:

1. Settings → Providers → see ChatGPT Plus and GitHub Copilot as their own rows
2. Click Connect → device-code dialog opens via Sanad's M3.11/M3.11.1 endpoints
3. Complete browser flow → credential lands in pool

Open follow-up: chatgpt-plus credentials currently can't activate models in the Models panel (catalog gap noted above). For full operator parity that's the next ~20 LOC. Then M6.5.4 chat-first home is the next bigger piece.

---

## Milestone 6.5.3 — native OAuth UX via Sanad orchestration (2026-04-27)

### What was completed

Operator pushed back on the paste-bundle OAuth UX after M6.5.2: "this is still not as convenient as opencode, we should just use their code for this bit." Picked path A from the three-way fork (Sanad-side OAuth orchestration vs Bāb proxy revival vs stay on paste). Cross-repo work landed:

- **Sanad-side (M3.11)**: `server/lib/oauth.ts` + 3 new routes (`GET /provider/auth`, `POST /provider/:id/oauth/authorize`, `POST /provider/:id/oauth/callback`). github-copilot device flow vendored from upstream's plugin layer. 6 new tests (44/44 passing). Live-verified end-to-end against real github.com. See Sanad LATESTMILESTONE M3.11 for details.
- **Bāb-side (this milestone)**: rewired the OAuth path of [`packages/app/src/bab/dialog-add-credential.tsx`](packages/app/src/bab/dialog-add-credential.tsx) to use Sanad's M3.11 endpoints natively. Added `startOAuthFlow()` + `completeOAuthFlow()` helpers in [`packages/app/src/bab/sanad-auth.ts`](packages/app/src/bab/sanad-auth.ts).
- **Native OAuth UX flow** (matches upstream opencode parity):
  1. User picks github-copilot → dialog shows GitHub deployment type picker (GitHub.com / GitHub Enterprise) — same UX shape as upstream's `DialogConnectProvider`
  2. User clicks "Sign in" → Bāb calls Sanad's authorize endpoint → Sanad calls github device-code endpoint → returns `{state, url, instructions}`
  3. Bāb opens the verification URL in a new tab + displays the user_code prominently (`AFA7-9A98` style) with a "Waiting for authorization…" pulsing indicator
  4. Bāb calls Sanad's callback endpoint which polls github until tokens come back — server-side polling means no browser keepalive concerns
  5. On success: Bāb calls `provisionCredentialSession(bundle)` (existing M6.5.1 path: creates a Sanad session, PUTs the auth bundle), `addCredential(...)` to the pool, auto-activates recommended models — same as the API-key path. User sees the credential land in the Providers tab.
  6. On failure (invalid input, github error, expired flow): error surfaces inline in the dialog with a "Try again" button.
- The old paste-bundle UI is **gone**. The Add Credential dialog now has a clean two-mode shape: API-key form for openai/anthropic/google/openrouter/etc., or sign-in flow for github-copilot. (chatgpt-plus is wired to call OAuth too but Sanad's PKCE flow lands in M3.11.1.)
- API-key path was refactored alongside: extracted `persistCredential()` so both paths share the post-auth credential-storage code (avoids drift).

### What was learned

- The architectural decision to have Sanad return the bundle to the client (instead of writing it server-side like upstream opencode does) was load-bearing. It preserved Bāb's per-credential-Sanad-session multi-account model end-to-end. The bundle round-trips through the browser briefly but never persists there — same threat model as the API-key path.
- `state` token bookkeeping turned out simple: one round-trip from authorize to callback. Bāb doesn't need to re-attach state on reload because OAuth flows are short-lived (≤15min) and the dialog is modal.
- Opening the verification URL in a new tab via `window.open` works fine when triggered from the Sign-in button click (browsers honor the user-gesture). If popup-blocked, the URL is also rendered as a clickable link in the dialog as fallback.

### Plan changes implied

- **chatgpt-plus PKCE** (depends on Sanad M3.11.1): Bāb's dialog already routes oauth providers through `startOAuthFlow()`. When Sanad ships PKCE for chatgpt-plus, the dialog needs a small addition — `method: "code"` from the authorize response means render a code-entry textfield instead of polling. ~30 LOC dialog change.
- The remaining Bāb roadmap (M6.5.4 chat-first home, M6.5.5 sandbox attachment) is unchanged. Tier routing (M6.5.3-original) is still deferred — the SSE re-pipe / per-credential-conversation decision is still architecturally open and the operator hasn't pushed on it yet vs OAuth which they explicitly did.

### Pointer for next agent

OAuth UX for github-copilot is done end-to-end. Operator can:

1. Settings → Providers → Connect GitHub Copilot
2. Pick GitHub.com (or Enterprise + URL)
3. Click Sign in → new tab opens at github.com/login/device, dialog shows code (e.g. `AFA7-9A98`)
4. Enter code in github, authorize
5. Dialog auto-closes, credential lands in Providers tab with redacted preview

The next agent's pick is either **M3.11.1 (Sanad-side PKCE)** to close the OAuth gap for chatgpt-plus, or **M6.5.4 (chat-first home)** to remove the project-required gate from the consumer flow. Operator's vision points at M6.5.5 (sandbox project attachment) as the bigger goal — M6.5.4 is the prerequisite there.

---

## Milestone 6.5.2 — model activation + 5-tier mode picker + composer rewire (2026-04-27)

### What was completed

Operator visual feedback after M6.5.1: "in the models panel we should be able to see all models from all accounts and providers logged in, any activated model can be used in any chat at any point, and then we have our five model switchers that allows users to just not think about that" — re-architected the picker around (account × model) activation as the unit, with 5 tier modes routing across the activated set.

- **Activated-models data**: extended `Credential` with an `activatedModels: string[]` field. New helpers in [`packages/app/src/bab/credentials.ts`](packages/app/src/bab/credentials.ts): `activateModel(credentialId, modelId)`, `deactivateModel(...)`, `isModelActivated(...)`, `listActivatedModels()` (flat list of activated rows across all activated credentials), `classifyModel(modelId)` (heuristic mapping ID → concrete tier), `recommendDefaultModels(catalog)` (one model per tier from the provider catalog, used to auto-activate on credential add so the 5-tier router has options out of the box).
- **`route(intent, options, pool)` router**: replaces the earlier `pickCredential`. Returns `{ credentialId, modelId, sanadSessionId, resolvedTier? }` for either `{ kind: "tier", tier }` or `{ kind: "pinned", credentialId, modelId }` intents. Tier resolution: classifies all activated rows by tier, prefers exact-tier matches in provider-priority order, falls back to LRU on `lastUsedAt` when there are ties.
- **Models settings panel** ([`packages/app/src/bab/settings-models.tsx`](packages/app/src/bab/settings-models.tsx)): replaces the upstream `SettingsModels`. Shows every connected credential with the full provider catalog from models.dev, per-row activate/deactivate toggle, tier badge per model, context-window + cost surfacing when models.dev provides it, filter input. "X / Y active" header per credential.
- **Composer mode picker** ([`packages/app/src/bab/dialog-select-mode.tsx`](packages/app/src/bab/dialog-select-mode.tsx)): replaces the upstream `DialogSelectModel` flow from the prompt-input composer. Top section: 5 tier modes (auto / cheap / cheap-fast / smart / smart-fast) with descriptions. Below: searchable list of activated (model + account) rows, each clickable to pin. Persists choice in localStorage (`bab.send-mode.v1`).
- **Composer button rewire** ([`packages/app/src/components/prompt-input.tsx`](packages/app/src/components/prompt-input.tsx)): the model-picker button now opens `DialogSelectMode` and renders a `BabModeLabel` showing either the tier name (`mode: smart`) or the pinned model + account label (`gpt-5 · copilot-personal`).
- **Pinned-model override on send** ([`packages/app/src/components/prompt-input/submit.ts`](packages/app/src/components/prompt-input/submit.ts)): when the user has pinned a specific model via the picker, the outgoing `promptAsync` swaps in that `{ providerID, modelID }`. Tier-mode routing (which would need to swap sessionID per message *and* re-pipe SSE events from the routed Sanad session back to the listener attached to the original sessionID) is **deferred** — see architectural note below.
- **Sidebar "Connect provider" button** + **Settings → Accounts tab** + **Bāb Models tab** all open the multi-account flow as the primary path. Upstream's Providers tab is kept for vanilla-opencode compat.

### What was learned (architectural)

The session model is the single biggest mismatch between upstream opencode and Bāb's multi-account need:

- **Upstream**: one logical conversation == one `sessionID`. All messages route to that sessionID. The composer's optimistic state, the timeline rendering, abort, share, revert, and the `GET /event` SSE listener are all keyed on this single sessionID.
- **Sanad (M3.6)**: auth is per-session — each session holds exactly one credential bundle. Multi-account therefore means N Sanad sessions (one per credential).
- **Bāb's multi-account model**: tier-mode routing across credentials means a single Bāb-level "conversation" must span multiple Sanad sessions. To make that work end-to-end, Bāb needs either (a) a session-translation layer that hijacks SSE events from the routed Sanad session and re-emits them on the upstream UI's listener under the original sessionID, OR (b) a Bāb-managed conversation abstraction where each "conversation" *is* one credential's Sanad session and switching credentials starts a new conversation thread.

For **M6.5.2 v0** (this milestone), pinned-model routing works (model name is swapped in the request); tier routing is decorative until the architecture above is in place. The Models panel and tier picker UI are useful even now: they show the operator what models are available across accounts and let them activate/deactivate, which is the persistent state the next milestone reads from.

### Plan changes implied

- **M6.5.3 — tier routing architecture**: pick (a) SSE re-pipe vs (b) per-credential conversations. Operator's framing ("any activated model can be used in any chat at any point") favors (a) — one conversation, router picks per message. (b) would feel like switching apps mid-conversation. Likely M6.5.3 splits: M6.5.3a = SSE bus translation prototype, M6.5.3b = wire per-message session swap when operator confirms the pattern works.
- **M6.5.4 — chat-first home (no project required)**: today the UI gates message-send on having an open project. Sanad sessions don't require a directory; the composer just needs a "no project, ephemeral conversation" path that works with multi-account routing once M6.5.3 lands.
- **M6.5.5 — sandbox project attachment** (operator vision 2026-04-27: "connect to a github project that works with python or bun, add environment variables and start working on it and vibe coding on it until completion"): big — likely splits into github-attach, env-var management, sandboxed code-exec runtime, preview server. Gated on M6.5.3 + M6.5.4 since multi-account routing should already work when projects come into the picture.

### Operator-driven restructure (same day, after first visual test)

Operator feedback on the first M6.5.2 cut: (1) the separate "Accounts" tab was confusing — should be folded into Providers; (2) Providers tab needs to support multiple accounts per provider directly; (3) clicking Connect on github-copilot/openai asked for an API key but should offer browser-OAuth like upstream opencode does. Restructure landed:

- **Accounts tab removed** — single "Providers" tab is now the multi-account home. Shows two sections: "Connected accounts" (grouped by provider, multiple rows possible per provider, each row = one credential with label + redacted preview + activate/pause/remove) + "Popular providers" (with a "Connect" button that becomes "Add another" once at least one account exists for that provider).
- **OAuth flow honest fix** — the Add Credential dialog now shows clear instructions for chatgpt-plus and github-copilot: run `opencode auth login <provider>` in a terminal, then `opencode auth show <provider> --json`, then paste the bundle. **Why the paste step instead of in-browser flow:** GitHub's device-flow + OpenAI's PKCE endpoints don't allow CORS, so the browser can't drive these flows directly. Upstream opencode runs them server-side via plugin hooks (`@opencode-ai/plugin`) which Sanad doesn't ship. Implementing this server-side is queued as **Sanad M3.x — provider OAuth orchestration endpoints**: once `/provider/{id}/oauth/authorize` + `/oauth/callback` exist on Sanad, Bāb can call them through the SDK and the paste step disappears.
- **"Other provider" row** added to popular providers — opens the dialog with no provider preselected, exposing the full models.dev catalog for less-common providers.

### Pointer for next agent

The activated-models data layer + Models panel + tier picker + pinned-model send override + multi-account Providers panel are landed. Operator can:

1. Settings → Accounts → Add credential (paste API key or OAuth bundle) → credential lands in Sanad with its own session, recommended models auto-activate
2. Settings → Models → see the full per-account catalog → activate/deactivate specific models
3. Click the composer's model-picker button → see 5 tier modes + filterable list of activated combos → pin one
4. Send messages: pinned model is sent on the request body; **tier routing is not yet active across credentials** (it would need M6.5.3 SSE re-pipe).

The next agent's job is **M6.5.3 — make tier routing actually serve messages**. Read the architectural note above + [`packages/app/src/bab/credentials.ts`](packages/app/src/bab/credentials.ts) `route()` for the resolution logic + [`packages/app/src/components/prompt-input/submit.ts`](packages/app/src/components/prompt-input/submit.ts) lines 155-180 for the integration point. Decide between SSE-bus-translation (option a) and per-credential conversations (option b) BEFORE writing code — this is a decision-shaped task, not an implementation-shaped task.

---

## Milestone 6.5.1 — multi-account credential pool + provider list fallback (2026-04-27)

### What was completed

- **Provider list fallback**: Sanad doesn't implement `GET /provider`, so the SPA was rendering an empty providers list (visible to operator: "providers list in bab is missing a lot of providers"). Fix in [`packages/app/src/context/global-sync/utils.ts`](packages/app/src/context/global-sync/utils.ts) — added `fetchModelsDevCatalog()` that calls `https://models.dev/api.json` (the same source upstream opencode's *server* uses internally) and synthesizes a `ProviderListResponse` with `connected: []`. Both bootstrap call sites in [`packages/app/src/context/global-sync/bootstrap.ts`](packages/app/src/context/global-sync/bootstrap.ts) now fall back to models.dev when `provider.list()` throws or returns an empty `all` array. Pure client-side graceful degradation (compat-matrix preserved).
- **Bāb credential pool data layer**: [`packages/app/src/bab/credentials.ts`](packages/app/src/bab/credentials.ts) — `Credential` type, localStorage-backed pool, `addCredential` / `removeCredential` / `setActivated` / `markUsed` / `setCooldown`, `redactApiKey` / `redactOAuth` (raw secrets NEVER persisted to localStorage — only redacted previews + metadata, per M6.4 prompt's NEVER-persist-raw-secrets rule), `tierProviderPriority` (cheap / cheap-fast / smart / smart-fast → ranked provider list), `pickCredential(tier, pool)` router with LRU round-robin and cooldown skip.
- **Sanad per-session auth wrapper**: [`packages/app/src/bab/sanad-auth.ts`](packages/app/src/bab/sanad-auth.ts) — `provisionCredentialSession(bundle)` calls `POST /session` then `PUT /auth/:sessionId` with `{ provider, apiKey }` (API-key path) or `{ provider, oauth: { access, refresh, expires, accountId? } }` (OAuth path). Rolls back on auth-attach failure.
- **Add Credential dialog**: [`packages/app/src/bab/dialog-add-credential.tsx`](packages/app/src/bab/dialog-add-credential.tsx) — provider picker grid (top 12 providers from the populated catalog), optional label, mode-switching form: API-key paste (anthropic, openai, openrouter, google, etc.) vs OAuth bundle JSON paste (chatgpt-plus, github-copilot — copy from `opencode auth login <provider>` output). On submit: `provisionCredentialSession` + `addCredential` to the localStorage pool.
- **Accounts settings panel**: [`packages/app/src/bab/settings-credentials.tsx`](packages/app/src/bab/settings-credentials.tsx) — credential list grouped by provider, per-row label + redacted preview + activate/pause + remove. Each provider group has its own "+ Add another" button. Cooldown / expired badges surface honestly.
- **Wired into Settings dialog**: new "Accounts" tab in [`packages/app/src/components/dialog-settings.tsx`](packages/app/src/components/dialog-settings.tsx) (above the upstream Providers + Models tabs, which are kept for vanilla-opencode compat).
- **Sidebar Connect button**: [`packages/app/src/pages/layout.tsx`](packages/app/src/pages/layout.tsx) `connectProvider` now opens `DialogAddCredential` instead of upstream's `DialogSelectProvider`. The Bāb path is the primary entry; upstream's dialogs still reachable via Settings → Providers.
- End-to-end verified against Sanad: `POST /session` → `PUT /auth/:id` with a fake openai key returned 204, and Sanad's `/health` confirmed `credentials_sessions` incremented.

### Honest scope: per-message routing is NOT yet done (DEFERRED to M6.5.2)

The credential pool + UI lets the operator add multiple credentials per provider. **What's still missing to make those credentials actually serve messages**: the upstream's send pipeline ([`packages/app/src/components/prompt-input/submit.ts`](packages/app/src/components/prompt-input/submit.ts) calls `sdk.client.session.promptAsync({ sessionID, ... })`) routes to the upstream session model — one session per project/conversation, all messages in the session go to the same `sessionID`. To wire `pickCredential` into the send flow, Bāb needs to:

1. Override the active `sessionID` per-send to the chosen credential's `sanadSessionId`.
2. Pass the conversation history as `parts[]` so cross-credential continuity holds (Sanad's `promptText` extraction already concatenates `parts[].text` per M3.6 — so the shape is compatible).
3. Reconcile the upstream's optimistic-message + rolling-history state with the per-message session-switch.

This is genuinely architectural work, not a small patch — the upstream session model assumes one session per conversation, and changing that ripples through the timeline rendering, abort handling, share/revert flows, etc. M6.5.2 will scope this properly. For v0 of M6.5.1, the credential pool is functional infrastructure that the next milestone activates.

### Plan changes implied / next milestones

Re-ordered queue per operator's 2026-04-27 message ("multi account, then five model switchers, then sessions without project, then sandbox"):

- **M6.5.2 — per-message routing**: wire `pickCredential` into the send pipeline. Includes the cross-credential conversation-history-passthrough story.
- **M6.5.3 — 5-tier model switcher** (M6.1.2 + M6.1.3 port to Solid): tier selector UI, `resolveAutoTier(prompt)`, "via X — auto → smart" message label.
- **M6.5.4 — chat-first home (no project required)**: today the upstream UI gates message-send on having an open project. Bāb consumer flow needs a "just chat" mode that creates a Sanad session against no project. This is partly already supported by Sanad (sessions don't require a directory) but the upstream UI gates it.
- **M6.5.5 — sandbox project attachment**: connect a GitHub repo (Python or Bun), attach env vars, run code, run a Bun preview server, iterate until completion. This is the long-term vision the operator articulated 2026-04-27 ("vibe coding on it until completion"). Big — likely splits into M6.5.5.x sub-milestones once the prior pieces stabilize.

### Pointer for next agent

The credential pool data layer + dialog + settings panel are landed and verified end-to-end against Sanad. Operator's primary acceptance criterion ("login with multiple accounts of the same provider easily") is now testable for the data path — visit `Settings → Accounts → Add credential`, paste a key, see it land in Sanad metrics (`/health` returns the incremented `credentials_sessions` count).

The next agent's first task is **M6.5.2 per-message routing** — the credential pool is decorative until messages route through it. Read [`packages/app/src/components/prompt-input/submit.ts`](packages/app/src/components/prompt-input/submit.ts) for the send pipeline, [`packages/app/src/bab/credentials.ts`](packages/app/src/bab/credentials.ts) for the router, and the M6.4 prompt at [`runs/m6-4-attempt-1/prompt.md`](runs/m6-4-attempt-1/prompt.md) for the conversation-continuity-via-parts approach.

---

## Milestone 6.5 — fork from sst/opencode v1.14.25 (replaces greenfield UI) (2026-04-27)

### What was completed

- Tagged the prior greenfield work as `greenfield-archive` (commit 89ab74c) before any destructive change. M0 → M6.4 (5-tier UI, SSE consumer, multi-credential routing spec) remain referenceable in git history.
- Wiped the greenfield surface (`frontend/`, `server.ts`, `index.html`, root `package.json`, `tsconfig.json`, `bun.lock`, `node_modules/`, `downloads/`) while preserving project memory: README, AGENTS, LATESTMILESTONE, plan/, runs/, .gitignore, .git/.
- Forked four packages from `~/apps/opencode-upstream/packages/` into `~/apps/bab/packages/`:
  - `app/` — the chat SPA (SolidJS + Vite + Tailwind + @kobalte/core; 247 src files)
  - `ui/` — shared component library (`@opencode-ai/ui`)
  - `sdk/js/` — opencode REST/SSE client (`@opencode-ai/sdk`)
  - `shared/` — shared types (`@opencode-ai/shared`)
- Wrote workspace root: `package.json` with `workspaces.packages = ["packages/*", "packages/sdk/js"]` and a `workspaces.catalog` block mirrored from upstream's monorepo root (necessary so all `catalog:` dependency refs in the forked packages resolve).
- Wrote `tsconfig.json` extending `@tsconfig/bun`, mirrored upstream's `bunfig.toml`, copied upstream `LICENSE` (MIT), and added `FORK.md` documenting attribution + divergence at the repo root.
- Branding diff applied (broader than the M6.5 launch prompt's "tab title only" — operator visual-tested after v0 and reported lingering OpenCode UI was confusing during testing, so swept user-facing surfaces in one pass): tab title; Logo SVG (OPENCODE pixel mark → SVG `<text>` rendering "Bāb باب" using the same fill-color variables); PWA manifest name + short_name; iOS apple-mobile-web-app-title meta; the upstream signature theme's display label (key stays `opencode` for compat); 14 English i18n keys where "OpenCode" was the brand. Preserved: non-English i18n files (M6.5.5 batch), internal package names, source comments, theme/shiki internal keys, real upstream product names like "OpenCode Zen". See verification.txt for the precise diff list.
- Default backend URL: no diff needed. Upstream's `getCurrentUrl()` in `packages/app/src/entry.tsx` already defaults to `http://localhost:4096` in DEV mode, which is exactly Sanad's port. Override via `VITE_OPENCODE_SERVER_HOST` / `VITE_OPENCODE_SERVER_PORT` env vars.
- `bun install` clean (932 packages, lockfile saved). One pre-existing peer-dep warning on `effect@4.0.0-beta.48` inherited from upstream — not blocking.
- `bun run dev` starts Vite cleanly. Dev URL: `http://localhost:3001/` (port 3000 was busy on the WSL2 box; Vite auto-picked 3001). Curl-confirmed the HTML shell ships, including `<title>Bāb</title>` and the `/src/entry.tsx` module endpoint serving HTTP 200.
- `runs/m6-5-attempt-1/verification.txt` records the full sequence + an operator manual browser checklist.

### What was learned

- The earlier launch prompt described `packages/app` as "Vite + React/TS"; it's actually **Vite + SolidJS** (`solid-js`, `@solidjs/router`, `@solidjs/meta`, `@kobalte/core`, `vite-plugin-solid`). All M6.5.x feature ports from greenfield-archive (5-tier UI, multi-credential router, corpus-trace surface) need to be reimplemented in Solid idioms — JSX is similar but reactivity primitives (signals, stores) replace React's hooks. Greenfield code is reference, not paste-target.
- The fork extraction was non-trivial because of Bun workspace **catalog** semantics: most `app` and `ui` deps are listed as `"catalog:"` placeholders that resolve from the monorepo root's `workspaces.catalog` block. Forking `packages/app` + `packages/ui` alone wouldn't have installed cleanly. The fix was to mirror the catalog block (subset relevant to these four packages) into `~/apps/bab/package.json`.
- The four packages we forked are tightly coupled: `app` imports `@opencode-ai/ui`, `@opencode-ai/sdk`, `@opencode-ai/shared`. Forking just `app` + `ui` (per the original M6.5 prompt) would have broken at install. Adding `sdk/js` + `shared` was load-bearing.
- Upstream's `getCurrentUrl()` already prefers `http://localhost:4096` when running on opencode.ai hostnames or in dev — a happy coincidence with Sanad's port choice. The Sanad/Bāb compat surface is therefore even more vanilla-shaped than the M6.5 prompt assumed.
- The first agent attempt (`bab-m6-5` tmux session) stuck mid-flight (event log stayed at 0 bytes, process alive but no output). Operator took over manually. Pattern observation: long agent runs that involve many small file ops on big copied trees may be susceptible to whatever wedged this session; future similar cuts should consider keeping the bulk-copy step as a single shell op outside the agent.

### Plan changes implied

The next milestones land on top of the fork rather than replacing it. Suggested order:

- **M6.5.1 — port multi-credential routing** (M6.4 spec): adapt the credential-pool state shape, AuthPanel-as-list, and `pickCredential(prompt, tier, pool)` router into `packages/app/src/`. The existing opencode auth dialogs (`dialog-connect-provider.tsx`, `dialog-custom-provider.tsx`) are the upstream surface to extend.
- **M6.5.2 — port 5-tier model selector** (M6.1.2 + M6.1.3): bring `tierCatalog.ts` + `resolveAutoTier` + the auto-resolution preview badge into the fork's model-picker (`dialog-select-model.tsx`).
- **M6.5.3 — corpus-trace surface** (M6.1.1 + M3.9): show consultation evidence in the assistant message turn, sourced from Sanad's `tool_trace` field on POST response and from `message.tool_call` / `message.tool_result` SSE events.
- **M6.5.4 — design Bāb logo** (replaces `packages/ui/src/components/logo.tsx`): designed asset replacing the OPENCODE pixel mark; only milestone where we deliberately widen divergence from upstream because the brand identity is the point.
- **M6.5.5 — i18n sweep**: replace hardcoded "OpenCode" mentions in i18n strings where they're user-visible in Bāb's path. Done in one batched commit so future upstream sync conflicts are localized.
- **Sanad M3.x follow-up** (carried forward from the earlier readiness check): POST `/session/:id/message` response payload returned empty `text` and empty `tool_trace[]` despite `passes_used: 2` and `outcome.success.count: 1`. Real Sanad-side response-payload bug to fix.

### Pointer for next agent

The fork is up. Operator's primary acceptance criterion ("I can log in with the provider easily like I can in opencode UI") is the next thing to verify — visit `http://localhost:3001/`, walk through provider connect, and report whether the experience is now opencode-parity.

After that, the natural M6.5.1 claim is multi-credential routing on top of the fork: that's the highest-leverage feature port from greenfield-archive because it directly answers the operator's "two GitHub accounts, two OpenAI subscriptions" framing.

---

## Milestone 6.2 — Bāb SSE consumer for progressive token render (2026-04-27)

### What was completed

- Updated [`server.ts`](server.ts) so the `/api/sanad/event` proxy path is treated as a long-lived SSE route instead of a normal 4-second upstream fetch. The proxy now preserves the streaming response body while still keeping the existing timeout/error behavior for ordinary REST routes.
- Extended the frontend message model in [`frontend/state.ts`](frontend/state.ts) so assistant turns can carry streaming lifecycle fields (`messageId`, `streamingText`, `streamingStatus`, `pass2Started`, `passesUsed`, `detectedShape`) and live tool rows can distinguish pending vs complete tool work.
- Reworked [`frontend/App.tsx`](frontend/App.tsx) around a persistent `EventSource('/api/sanad/event')` connection that opens when Bāb has a connected session and stays live for the session.
- Changed the send flow so each prompt now creates an in-flight assistant placeholder message immediately. That placeholder is updated by SSE events in-place:
  - `message.start` binds the remote `messageID`, `passes_used`, and `detected_shape`
  - `message.pass_started` flips the synthesis UX from pass 1 to pass 2
  - `message.delta` progressively appends text
  - `message.tool_call` and `message.tool_result` live-update consultation evidence
  - `message.complete` finalizes the message using Sanad's authoritative streamed `full_text` + `tool_trace`
  - `message.error` surfaces a clear assistant-side failure card instead of leaving the UI in a wait state
- Kept the M6.1.1 POST-response path load-bearing. If SSE never reaches `message.complete`, Bāb now waits briefly after the POST resolves and then falls back to the POST payload exactly so vanilla-opencode-style backends still render correctly.
- Simplified abort handling by choosing the whole-channel restart approach: abort cancels the in-flight POST, removes the in-flight assistant placeholder, closes the SSE connection, and immediately opens a fresh one for the session.
- Reworked [`frontend/ChatPanel.tsx`](frontend/ChatPanel.tsx) and [`frontend/index.css`](frontend/index.css) so the in-flight assistant turn renders progressive text with a pulsing cursor, synthesis pass hints, and live corpus-consultation lines instead of the old elapsed-time spinner card.
- Added verification notes in [`runs/m6-2-attempt-1/verification.txt`](runs/m6-2-attempt-1/verification.txt), including the proxied curl SSE capture and the local operator browser checklist.
- Re-ran `bunx tsc --noEmit` successfully.

### What was learned

- The proxy itself was already capable of forwarding SSE incrementally; the real bug was policy, not transport: treating `/event` like a normal REST call with the shared 4-second timeout would have made the route fragile even when Bun's streaming machinery was otherwise correct.
- Using the assistant placeholder as a real persisted message object is cleaner than keeping a parallel "thinking card" state. It lets streamed text, live tool evidence, and final fallback all converge on the same local message record.
- The compatibility rule from M6.1.1 applies cleanly to transport too: streamed `message.complete` is authoritative when it arrives, but the POST body remains the load-bearing fallback for backends that do not emit Sanad's message-token event family.
- Restarting the whole `EventSource` on abort is the simpler and safer v0 behavior. It avoids stale events from the just-cancelled turn attaching to the next prompt, and the reconnect cost is negligible relative to the rest of the chat round-trip.
- The live backend on this machine currently emits `message.start` followed by `message.error` for test prompts before any `message.delta` events. That did not block verifying the Bāb proxy and error-path behavior, but it is an operator/runtime quirk worth recording separately from the Bāb-side implementation.

### Plan changes implied

- M6.3 can build on this without revisiting the fallback contract: streamed conversation branching, richer mobile layout, or better reconnection observability are all now orthogonal UX refinements.
- If Sanad later emits richer streamed metadata (for example tool/provider timing or explicit fallback markers), Bāb should continue to prefer streamed authoritative fields first and keep the POST payload only as the compatibility backstop.
- If operator testing shows stuck partial turns after reload are a real issue, the next small Bāb follow-up should reconcile persisted `streamingStatus !== complete` messages on boot rather than reintroducing a separate wait-state abstraction.

### Pointer for the next agent

- Treat M6.2 as closed on the Bāb side. Claim M6.3 next unless priorities change, and build on top of this dual-path transport contract rather than replacing it.

## Milestone 6.1.3 — auto tier and shape-driven client-side resolution (2026-04-27)

### What was completed

- Added a shared prompt-shape module in [`frontend/promptShape.ts`](frontend/promptShape.ts) so Bāb's mirrored `detectPromptShape(...)` heuristic can be reused by both the synthesis wait-state UI and the new auto-tier resolver without a state-module import cycle.
- Expanded [`frontend/tierCatalog.ts`](frontend/tierCatalog.ts) so the tier surface now distinguishes `TierOption` from `ConcreteTier`, adds the fifth `auto` option, and defaults first-load state to `auto`.
- Added `resolveAutoTier(prompt)` in the tier catalog. The shipped browser-only mapping is:
  - `synthesis` -> `smart`
  - `list` -> `cheap-fast`
  - `conversational` -> `cheap-fast`
  - code-heavy prompts with fenced blocks or cheap "fix/debug/refactor code" signals -> `smart-fast`
  - empty / very short prompts -> `cheap-fast`
- Extended persisted chat metadata in [`frontend/state.ts`](frontend/state.ts) so each message can now carry both the originally requested tier (`requestedTier`) and the concrete resolved tier (`resolvedTier`) alongside the final resolved model.
- Updated [`frontend/App.tsx`](frontend/App.tsx) so the send path keeps the M6.1.2 wire contract intact:
  - when the selected tier is `auto`, Bāb resolves prompt -> concrete tier -> explicit `model` entirely client-side before `POST /session/:id/message`
  - when the selected tier is one of the original four, the behavior stays the same as M6.1.2
- Updated [`frontend/ChatPanel.tsx`](frontend/ChatPanel.tsx) so the tier selector now renders five buttons with `auto` first, shows a live badge under the textarea while `auto` is selected (`auto will pick: ...`), and labels assistant turns with the full resolution chain (`via <model> — auto → <tier> tier`).
- Adjusted [`frontend/index.css`](frontend/index.css) for the five-option layout and the new preview badge styling.
- Added verification notes in [`runs/m6-1-3-attempt-1/verification.txt`](runs/m6-1-3-attempt-1/verification.txt), including the shipped heuristic, example prompt resolutions, and a manual browser checklist.
- Re-ran `bunx tsc --noEmit` successfully.

### What was learned

- The heuristic was already mirrored cleanly enough that the right change was extraction, not reinvention. Moving prompt-shape detection into a small shared module avoided a circular dependency between state persistence and tier resolution.
- `auto` only stays honest if it resolves to the already-shipped four-tier surface rather than inventing a new transport concept. Persisting both `requestedTier` and `resolvedTier` gives the UI enough information to explain what happened without leaking any new field onto the wire.
- The code-heavy exception is cheap but useful. Fenced blocks and plain-English "fix this code" / "debug" prompts are easy to detect client-side and are a better fit for `smart-fast` than the generic conversational fallback.
- Very short prompts are inherently ambiguous; defaulting them to `cheap-fast` is a safer product default than over-classifying them as synthesis.

### Plan changes implied

- M6.2 is still the right next claim. When streaming lands, the same `requestedTier` / `resolvedTier` / `resolvedModel` metadata should move onto streamed assistant turns so the resolution chain remains visible during partial output.
- If future operator testing shows the code-heavy exception overfires, the place to tune it is the Bāb-local `resolveAutoTier(...)` pre-resolution step rather than the wire contract or Sanad's orchestration heuristic.

### Pointer for the next agent

- Claim M6.2 next: preserve this browser-only auto-tier resolution path, then layer streaming/event rendering on top of the same explicit-model request contract and the same per-message resolved-tier metadata.

## Milestone 6.1.2 — client-side tier UI and model resolution (2026-04-27)

### What was completed

- Added a new frontend tier catalog in [`frontend/tierCatalog.ts`](frontend/tierCatalog.ts) that maps all four supported providers (`openai`, `anthropic`, `chatgpt-plus`, `github-copilot`) across the four product tiers (`cheap`, `cheap-fast`, `smart`, `smart-fast`) to concrete model names.
- Documented the catalog rationale inline, including where tiers intentionally collapse to the same model because the provider surface does not expose a meaningfully distinct alternative.
- Added `resolveTier(provider, tier)` plus a Bāb-local `defaultModelForProvider(...)` fallback that mirrors Sanad's current defaults:
  - `openai` / `chatgpt-plus` -> `gpt-5.4-mini`
  - `github-copilot` -> `gpt-5-mini`
  - `anthropic` -> `claude-sonnet-4-20250514`
- Extended the persisted frontend session state in [`frontend/state.ts`](frontend/state.ts) with a `tier` field, defaulting to `smart`, and kept that preference in `localStorage` alongside session id, provider metadata, and message history.
- Added a four-option tier selector to the chat composer in [`frontend/ChatPanel.tsx`](frontend/ChatPanel.tsx). The selector is disabled during in-flight sends and stays responsive on mobile via a 2-column fallback layout.
- Wired the send path in [`frontend/App.tsx`](frontend/App.tsx) so Bāb now resolves `(session.provider, session.tier)` client-side and sends the existing wire payload with explicit `model: "..."` on `POST /session/:id/message`.
- Stored the resolved model and tier on each local chat message so assistant replies can show a subtle `via <model> · <tier> tier` label without any server contract change.
- Added verification notes in [`runs/m6-1-2-attempt-1/verification.txt`](runs/m6-1-2-attempt-1/verification.txt), including the exhaustive shipped catalog table, concrete curl payload examples, and the manual browser checklist.
- Re-ran `bunx tsc --noEmit` successfully.

### What was learned

- The compatibility architecture for tier semantics is clean exactly because Bāb resolves the tier before the request leaves the browser. The server continues to see plain old `model` and remains compatible with both Sanad and vanilla opencode backends.
- Several provider tier cells honestly collapse:
  - OpenAI: `cheap == cheap-fast`, `smart == smart-fast`
  - GitHub Copilot: `cheap == cheap-fast`, `smart == smart-fast`
  - ChatGPT Plus: `cheap == cheap-fast`, `smart == smart-fast`
  This is better than fabricating fake distinctions in the UI.
- Anthropic is the least repo-verified part of the table. Sanad currently hard-defaults to versioned Sonnet (`claude-sonnet-4-20250514`), while Bāb's tier table uses the newer Haiku / Sonnet / Opus family naming from Anthropic's public model docs. That is a reasonable product mapping for the client UI, but it should be treated as best-effort until Sanad grows live per-provider capability discovery.
- The assistant-side `via <model>` label is useful not just for user comprehension but also for backend debugging: once Bāb owns tier resolution, surfacing the concrete model immediately explains many latency / cost / quality differences without inspecting network traffic.

### Plan changes implied

- A future Sanad milestone can add optional server-side tier resolution as a separate capability for vanilla opencode TUI users who want tier semantics without Bāb. This should be framed as a follow-up milestone, effectively a Sanad-side `M3.10`, not as a revision to the contract landed here.
- Cross-provider tier routing stays a Sanad-only super-power for multi-provider sessions in M4+; Bāb's tier UI should remain a thin client-side resolver rather than trying to grow routing intelligence on its own.
- M6.2 remains the natural next Bāb milestone: streaming/event consumption. The tier selector does not conflict with that work; the resolved-model label should simply move onto streamed assistant turns when streaming lands.

### Pointer for the next agent

- Claim M6.2 next unless operator priority changes: keep this client-side tier resolution intact, and layer streaming/event rendering on top of the same explicit-model request path.

## Milestone 6.1.1 — prefer Sanad M3.9 fields, keep vanilla fallback (2026-04-27)

### What was completed

- Updated Bāb's assistant-message metadata path to prefer Sanad's additive M3.9 response fields when they are present on `POST /session/:id/message`:
  - `tool_trace` now drives the consultation UI authoritatively
  - `passes_used` now drives the synthesis-path badge authoritatively
  - `detected_shape` is stored and surfaced as a small debug label in the assistant metadata card
- Kept the M6.1 assistant-text parsing path intact as the vanilla-opencode-compatible fallback when those additive fields are absent.
- Expanded the assistant metadata card so Sanad-backed replies now show richer evidence:
  - tool name
  - compact argument summary (for example queried strand)
  - result count
  - `first_result_summary` when Sanad includes it
- Made the fallback path visually distinct with a muted hint so operators can tell when Bāb is inferring consultation evidence from text instead of receiving authoritative trace data.
- Added a lightweight backend probe in the header using `GET /metrics`:
  - `Backend: Sanad` when the Sanad-only route exists
  - `Backend: vanilla opencode` on `404`
  - `Backend: unknown` otherwise
- Saved verification notes and proxied Sanad payload captures in `runs/m6-1-1-attempt-1/verification.txt`.
- Re-ran `bunx tsc --noEmit` successfully.

### What was learned

- The compatibility constraint is genuinely load-bearing: the right Bāb behavior is not "switch to authoritative fields" but "use authoritative fields when present, otherwise keep the text-derived evidence path alive."
- Once `tool_trace` is present, Bāb should trust it over assistant-text name parsing. That avoids falsely implying corpus consultation from model-known precedents when Sanad explicitly reports no tool usage.
- Sanad's `first_result_summary` is enough to make the consultation UI feel materially more grounded without exposing large tool payloads.
- A small backend-mode probe is cheap and useful, but it must stay advisory only; the message-path fallback discipline is what actually preserves vanilla compatibility.

### Plan changes implied

- M6.2 should still be the main next milestone: streaming/event consumption across both repos, now with the same compatibility discipline applied to transport as was applied here to metadata.
- If operator priority shifts away from streaming, a smaller Bāb-only M6.1.2 could refine client-side tier/feature resolution and mode messaging, but it should not reopen the authoritative-vs-fallback contract settled here.

### Pointer for the next agent

- Claim M6.2 next: streaming across Sanad and Bāb, while preserving the same dual-path compatibility rule where Sanad extras are preferred but vanilla-opencode behavior still works.

## Milestone 6.1 — chat polish (2026-04-27)

### What was completed

- Upgraded the Bāb frontend from the M6 bootstrap shell into a persistent local operator UI:
  - session id, provider selection, connected credential metadata, and message history now persist through `localStorage`
  - persisted credential state stores metadata only: provider, connected boolean, and a redacted preview; raw secrets are not stored client-side
  - added `Clear conversation` to wipe the local state and `Disconnect` to call `DELETE /api/sanad/auth/:sessionId` and clear persisted credential metadata
- Added clearer request lifecycle UX in the chat panel:
  - disabled the composer during in-flight requests
  - added a spinner, elapsed-time counter, and synthesis-sensitive waiting copy
  - added an `Abort` action that cancels the in-flight fetch and returns the UI to ready state
- Added visible error handling across the browser flow:
  - top-level network banner with retry for unreachable Sanad / browser-side network failures
  - inline auth errors from Sanad `PUT /auth/:id` 4xx bodies
  - explicit provider failure and token-refresh failure handling for chat requests
  - proxy-side timeout/catch path so unreachable Sanad now returns a deterministic JSON 502 instead of hanging until Bun times out
- Added onboarding and auth polish:
  - first-run explainer above the auth panel when no session exists yet
  - provider auto-detection from pasted credential shape (`sk-`, `gho_`, or OAuth JSON with `access`)
  - connect button reflects current state (`Connect`, `Connecting...`, or `Connected as ...`)
- Added assistant-message metadata rendering:
  - each assistant message now shows timestamped metadata blocks for corpus consultation and synthesis path
  - because Sanad does not expose tool traces in `PromptResult` yet, Bāb falls back to parsing named precedents from the assistant text and infers synthesis-path status with the same prompt-shape heuristic Sanad uses
- Saved M6.1 verification notes in `runs/m6-1-attempt-1/verification.txt`
- Re-ran `bunx tsc --noEmit` successfully

### What was learned

- Sanad already computes and stores `toolTraces` during orchestration, but `POST /session/:id/message` still returns only `{ info, parts }`. That means Bāb cannot render authoritative per-turn MCP/aapi consultation data yet from the response body alone.
- The right Bāb-side v0.1 workaround is lightweight: parse named precedents from assistant text, surface a "Sanad consulted the corpus" badge when that evidence exists, and infer synthesis-path UI from the same prompt-shape gate Sanad uses.
- The proxy needed its own upstream timeout. A plain `fetch()` catch was not enough because a dead upstream could leave Bun waiting long enough to emit an empty timed-out response before the browser saw a useful error body.
- `localStorage` persistence was straightforward once the persisted shape was narrowed to user-safe metadata. The only subtlety was making `Clear conversation` truly clear by removing the storage key when the state returns to the bootstrap baseline.

### Plan changes implied

- Sanad needs a follow-up milestone to expose per-response orchestration metadata in `PromptResult`, minimally `toolTraces` and ideally an explicit synthesis/pass count field. This should land upstream rather than asking Bāb to keep guessing from text.
- M6.2 should stay focused on real streaming / SSE rendering across both repos rather than expanding more browser heuristics. The wait UX is now acceptable without streaming, but the next meaningful improvement is live partial output and event-driven status.

### Pointer for the next agent

- Claim M6.2: real SSE streaming across Sanad and Bāb. Extend Sanad's message surface to expose authoritative per-turn orchestration metadata (`toolTraces`, synthesis/pass count, and partial events) and switch Bāb from request/response waiting cards to live event consumption.

## Milestone 0 — Bāb bootstrap (2026-04-27)

### What was completed

- Created the initial repo planning surface: `README.md`, `AGENTS.md`, `plan/00-scope.md`, and `plan/01-sanad-protocol-client.md`.
- Added a Bun-first project scaffold with `package.json`, `tsconfig.json`, `server.ts`, `index.html`, and a minimal React frontend under `frontend/`.
- Implemented a local proxy server on port `4099` that forwards Bāb's `/api/sanad/*` requests to Sanad's existing REST surface, defaulting to `http://localhost:4096`.
- Implemented a bootstrap chat UI with:
  - provider selection for `openai`, `anthropic`, `chatgpt-plus`, and `github-copilot`
  - BYOK paste flow for API keys or OAuth JSON
  - automatic session creation before auth injection or first message
  - request/response chat display using Sanad's `POST /session/:id/message` result shape
- Verified dependency installation, module bootstrap, HTML shell serving, and live `/api/sanad/health` proxying to a local Sanad instance.
- Verified an extra `bunx tsc --noEmit` pass after adding React type packages, so the bootstrap frontend typechecks cleanly under the Bun-flavored tsconfig.
- Saved verification output in `runs/m6-attempt-1/verification.txt`.

### What was learned

- Sanad's client contract is stable enough for a thin consumer shell: `POST /session`, `PUT /auth/:id`, `POST /session/:id/message`, and `GET /health` are sufficient for a v0 chat flow.
- The assistant response body Bāb needs is small: the useful text is in `parts[].text`, so v0 can render plain assembled text without implementing Sanad's event stream yet.
- GitHub Copilot is the most consumer-friendly bootstrap auth path for local dogfood because Sanad already accepts its OAuth bundle shape and also documents the `refresh === access`, `expires === 0` shorthand used by real tokens.
- Streaming, onboarding, persistence across refresh, and richer response rendering are all product-real features, but they are separable from this first protocol bootstrap.

### Plan changes implied

- `plan/01-sanad-protocol-client.md` should stay explicit that SSE is documented but deferred; the next milestone should add an event-consumption path rather than stretching the request/response polling shape.
- A future Bāb plan file should describe consumer-flavored instructions separately from Sanad's developer-flavored `instructions.md`, but that is not required for the local bootstrap shell.
- If Bāb keeps supporting GitHub Copilot shorthand paste, that behavior should be documented as a UI convenience layered over Sanad's stricter OAuth bundle contract.

### Pointer for the next agent

- Claim M6.1: real chat UX. Add streaming SSE consumption, clearer connect/onboarding states, better mobile layout, and more legible assistant message rendering before touching compute sandboxes or paywall work.
