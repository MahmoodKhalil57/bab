# Fork attribution

Bāb is a fork of [`sst/opencode`](https://github.com/sst/opencode) at **v1.14.25**, MIT-licensed.

The upstream license is preserved at [`LICENSE`](./LICENSE).

## Divergence from upstream

Minimal, by design — to keep future syncs from upstream painless.

1. **Branding** — user-facing text only: browser tab title and rendered app name change `OpenCode` → `Bāb`. Internal package names (`@opencode-ai/app`, `@opencode-ai/ui`, `@opencode-ai/sdk`, `@opencode-ai/shared`), TypeScript type names, source comments, and API paths are kept identical to upstream.
2. **Default backend URL** — the dev-time default for `VITE_API_URL` is `http://localhost:4096` (Sanad). The upstream default is the embedded server / `https://api.opencode.ai`. Configurable via env at build/dev time.
3. **Workspace layout** — only `app`, `ui`, `sdk/js`, and `shared` packages are forked. The wider opencode monorepo (TUI runtime, desktop-electron, console, slack, etc.) is intentionally not included.

## Why fork

Greenfield Bāb (M0 → M6.2) shipped a 5-tier UI + SSE consumer + tool-trace surface, but didn't reach UX parity with `opencode web` (auth flows, model picker, change viewer). Forking the upstream chat SPA gets us to parity instantly; Bāb-specific features port on top in subsequent milestones.

## Rebase posture

Treat upstream as read-only at `~/apps/opencode-upstream/`. Fetch new tags, diff against the fork, port relevant changes inward. Keeping divergence small (branding + backend URL) is what makes that loop cheap.
