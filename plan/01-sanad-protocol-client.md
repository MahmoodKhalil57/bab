# plan/01-sanad-protocol-client.md — Bāb as a Sanad client

This file records the client-side contract Bāb depends on from Sanad.

## Base Model

- Bāb is a consumer of Sanad, not a co-owner of Sanad source.
- Bāb talks to Sanad through a local proxy at `/api/sanad/*`.
- Default Sanad origin for local bootstrap: `http://localhost:4096`.

## Endpoints Used In v0

### `POST /session`

- Creates a Sanad session before credentials or prompts are sent.
- Bāb can send an empty JSON object for bootstrap use.
- Response contains a session object with `id`, which Bāb stores in local state.

### `PUT /auth/:id`

- Injects per-session provider credentials into Sanad's in-memory `amana` store.
- Supported providers for Bāb bootstrap:
  - `openai` with `{ provider, apiKey }`
  - `anthropic` with `{ provider, apiKey }`
  - `chatgpt-plus` with `{ provider, oauth: { access, refresh, expires, accountId? } }`
  - `github-copilot` with `{ provider, oauth: { access, refresh, expires, accountId? } }`
- v0 UI is BYOK-paste only. OAuth browser flows are deferred to v1+.

### `POST /session/:id/message`

- Sends the user's prompt to Sanad.
- v0 request body shape:

```json
{
  "parts": [{ "type": "text", "text": "user prompt here" }]
}
```

- Response shape includes `info` plus `parts[]`; Bāb assembles text from `parts[].text` and renders that as the assistant reply.

## Endpoints Documented But Deferred

### `GET /event`

- Sanad exposes SSE for live session and message events.
- Bāb v0 does not consume it.
- M6.1 should use this endpoint for streaming assistant output and session status updates.

## Session Lifecycle In Bāb v0

1. User opens the page.
2. Bāb has no session yet.
3. On `Connect` or first `Send`, Bāb calls `POST /session`.
4. Bāb stores `sessionId` in memory.
5. Bāb calls `PUT /auth/:id` with the pasted credentials.
6. Bāb calls `POST /session/:id/message` for each prompt.
7. Refreshing the page resets local state; no persistence layer exists yet.

## Error Handling

- Proxy errors should pass through Sanad's HTTP status and body when possible.
- Client UI should show a plain error string rather than hiding failures.
- Bāb must not log raw credentials to the console.
