# plan/00-scope.md — Bāb v0 scope

Bāb is the browser-facing chat shell for Sanad.

## In Scope For M6 v0

- Bun-served single-page app
- Local React chat shell
- Session creation against Sanad
- BYOK credential injection against Sanad
- Request/response message sending through Sanad
- Minimal documentation and verification artifacts

## Not In Scope For M6 v0

- Streaming SSE rendering
- User accounts or auth gating
- Paywall or billing
- Sandbox compute for Python or UI previews
- Deployment, CI, domains, or public hosting
- Long-term session persistence beyond the in-memory page state

## Dependency

This repo treats Sanad as the stable brain contract. See `/home/mk/apps/sanad/plan/07-sibling-product.md` for the upstream framing Bāb is implementing.
