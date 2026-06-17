# Bāb

Bāb (باب, "door") is the consumer-facing web app that gives non-developer users a chat surface over the Sanad brain.

## Three-Layer Split

- UI: Bāb owns the browser chat surface and local session state.
- Brain: Sanad owns provider routing, aapi-backed reasoning, and response orchestration.
- Compute: future Bāb milestones will add sandboxed Python and UI-preview execution.

This repo is the M6 bootstrap only: a minimal Bun + React single-page app that creates Sanad sessions, injects BYOK credentials, and sends request/response chat messages through a local proxy.

See `plan/` for scope and protocol notes.

## Run Locally

1. Install dependencies in this repo: `bun install`
2. Start Sanad in another terminal: `cd /home/mk/apps/sanad && bun --hot server/index.ts`
3. Start Bāb here: `bun --hot server.ts`
4. Open `http://localhost:4099`
5. Choose a provider:
   - `openai` or `anthropic`: paste the raw API key
   - `chatgpt-plus`: paste the OAuth bundle JSON
   - `github-copilot`: paste either the OAuth bundle JSON from `~/.local/share/opencode/auth.json` or a raw `gho_...` token shorthand
6. Click `Connect`
7. Ask a synthesis-shape question such as `What is a principled way to think about the tradeoff between simplicity and flexibility?`
8. The app sends the prompt to Sanad and renders the returned text response.

## Notes

- Default Sanad base URL: `http://localhost:4096`
- Override with `SANAD_BASE_URL=http://host:port bun --hot server.ts`
- Default Bāb port: `4099`
- Streaming SSE is intentionally deferred to M6.1+
