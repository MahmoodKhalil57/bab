# Bāb cloud-deployment recipe

## Goal

Deploy Bāb as a publicly-accessible SPA at a permanent URL (for example `bab.example.com`). It must talk to a deployed Sanad instance. Before Sanad M4 is live in cloud, Bāb can point at an operator-managed tunnel for local Sanad.

## Build target

Bāb is a SolidJS SPA built with Vite. In `packages/app/package.json`, the build script is `vite build`, so `bun run build` from `packages/app` emits a static `dist/` bundle.

- Framework: SolidJS + Vite
- Build command: `cd packages/app && bun install && bun run build`
- Output directory: `packages/app/dist`
- Rendering model: static SPA, no SSR requirement discovered from current app package

## Deploy target options

| Target | Pros | Cons | Recommended? |
|---|---|---|---|
| **Cloudflare Pages** | Excellent fit for static SPAs, free SSL, custom domains, edge CDN, easy GitHub deploys, aligns well if Sanad lands on Cloudflare | Runtime env is build-time for Vite SPA, so Sanad endpoint changes require rebuild/redeploy | ✅ Top pick |
| **Vercel** | Very polished DX, fast previews, simple Git integration, custom domains | Less strategically aligned if Sanad infrastructure standardizes on Cloudflare, free-tier limits can show up earlier | ✅ Strong alternative |
| **Netlify** | Mature SPA hosting, redirects support, stable static hosting | Less attractive than CF Pages for this specific stack, slower default feedback loop | OK fallback |
| **GitHub Pages** | Very cheap and simple for pure static assets | Weak env handling, awkward preview workflow, poorer operational fit for a product SPA | ❌ Not recommended |

**Recommend: Cloudflare Pages.**

Reason: Bāb is already a plain Vite SPA, so CF Pages gives the cleanest static deployment path now, while staying close to a likely Sanad-on-Cloudflare future.

## Current env shape in code

Current app code already uses Vite env variables rather than `process.env` directly.

- `import.meta.env.VITE_OPENCODE_SERVER_HOST`
- `import.meta.env.VITE_OPENCODE_SERVER_PORT`
- `import.meta.env.VITE_OPENCODE_CHANNEL`

There is also existing Sanad-specific code in `packages/app/src/bab/sanad-auth.ts` that falls back to `localhost:4096` in dev.

## Recommended Sanad connection config

For deployment, prefer a single origin variable instead of separate host/port values.

```bash
# packages/app/.env.production
VITE_SANAD_URL=https://sanad.example.com
VITE_OPENCODE_CHANNEL=prod
```

If the current code still expects split host/port values, either:

1. Keep compatibility temporarily with:

```bash
VITE_OPENCODE_SERVER_HOST=sanad.example.com
VITE_OPENCODE_SERVER_PORT=443
VITE_OPENCODE_CHANNEL=prod
```

2. Or do the better cleanup: centralize all API/auth calls onto `import.meta.env.VITE_SANAD_URL`, with `http://localhost:4096` as local fallback.

## Env config matrix

| Env | Bāb URL | Sanad URL | Build-time env values | Notes |
|---|---|---|---|---|
| Dev | `http://localhost:4444` or Vite default local port | `http://localhost:4096` | `VITE_OPENCODE_SERVER_HOST=localhost`, `VITE_OPENCODE_SERVER_PORT=4096`, `VITE_OPENCODE_CHANNEL=dev` | Current local shape matches existing code paths |
| Staging | `https://bab-staging.pages.dev` | `https://sanad-staging.example.com` | Prefer `VITE_SANAD_URL=https://sanad-staging.example.com`; if not refactored yet, use split host/port values | Use preview branch deploys |
| Prod | `https://bab.example.com` | `https://sanad.example.com` | Prefer `VITE_SANAD_URL=https://sanad.example.com`; if not refactored yet, use split host/port values | Main branch only |
| Pre-M4 bridge | `https://bab-staging.pages.dev` | Operator tunnel such as `https://sanad-operator.example-tunnel.dev` | `VITE_SANAD_URL=<tunnel URL>` | Useful while Sanad cloud env is not ready |

## CI/CD recipe (Cloudflare Pages, GitHub-driven)

### Cloudflare Pages project

- Framework preset: `None` or `Vite`
- Root directory: repository root
- Build command: `cd packages/app && bun install && bun run build`
- Build output directory: `packages/app/dist`
- Production branch: `main`
- Preview branches: enabled

### Required environment variables in Cloudflare Pages

- Preview / staging:
  - `VITE_SANAD_URL=https://sanad-staging.example.com`
  - or temporary compatibility values for `VITE_OPENCODE_SERVER_HOST` and `VITE_OPENCODE_SERVER_PORT`
- Production:
  - `VITE_SANAD_URL=https://sanad.example.com`
  - `VITE_OPENCODE_CHANNEL=prod`

### Deploy flow

1. Connect GitHub repo to Cloudflare Pages.
2. Configure the build command as `cd packages/app && bun install && bun run build`.
3. Set output directory to `packages/app/dist`.
4. Add preview and production env vars for the Sanad target.
5. Attach custom domain `bab.example.com` after first successful production deploy.
6. Ensure Sanad CORS allows the deployed Bāb origins.

## Sanad-side requirements

The Bāb deploy is only half of the connection story. Sanad must also be configured correctly.

1. CORS must allow `https://bab.example.com` and any staging domain used by Pages.
2. Auth endpoints used by Bāb must be reachable from the public internet.
3. TLS must be valid on the Sanad hostname.
4. If cookies are used instead of bearer tokens, cookie domain, `SameSite`, and secure flags must be configured for cross-origin browser usage.

## Operational checklist

1. Confirm all API/auth calls in Bāb resolve against a single Sanad base URL.
2. Keep `localhost:4096` fallback for local dev only.
3. Verify the built SPA does not hardcode local URLs in `dist/`.
4. Verify staging deploy can sign in and fetch data against staging Sanad.
5. Configure uptime monitoring for both the Pages site and the Sanad API origin.
6. Add custom domain and verify automatic SSL issuance.

## Recommended near-term code delta

Smallest good change before production:

1. Introduce `VITE_SANAD_URL` as the canonical base URL.
2. Preserve localhost fallback in dev.
3. Route existing Sanad auth and API calls through that single origin.

This avoids environment drift between auth code and non-auth API code.

## Open questions for operator

1. Launch domain: use `bab.pages.dev` first, or cut directly to `bab.example.com`?
2. Is Sanad auth token-based for Bāb from day 1, or will cookies/session auth be used across origins?
3. Should preview deploys point at shared staging Sanad, or should each preview deploy be manually switchable to a tunnel/local operator backend?
4. Is anonymous read-only usage allowed at launch, or is the product login-gated immediately?
5. Should analytics and error reporting be included in the first cloud deploy, or deferred until after auth is stable?
