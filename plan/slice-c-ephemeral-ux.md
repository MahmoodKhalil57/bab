# Slice C — Ephemeral session UX scoping

## What ephemeral mode should show that regular sessions DON'T

- A clear no-save / not-persisting banner near the top of the session UI.
- A warning that conversation state will disappear when the browser tab closes or reloads.
- A distinct credential or identity picker if ephemeral mode needs a per-session default.
- A visible session identifier or restore hint only if ephemeral sessions can be recovered by URL.
- A stronger “temporary workspace” framing, so users understand this is not a project-backed session.

## What ephemeral mode should NOT show that regular sessions DO

- No project-directory breadcrumb or directory-scoped navigation chrome.
- No save-to-history or project-persistence controls that imply durable state.
- No session-list sidebar if it depends on project-backed session history.

## Concrete next-step files to create or modify

1. Add a new `packages/app/src/components/session/no-save-banner.tsx` component (~20 lines) for the ephemeral warning.
2. Modify `packages/app/src/pages/ephemeral-session.tsx` to wrap `SessionRoute` with the ephemeral banner and/or mode flag.
3. Update `packages/app/src/pages/session.tsx` so `SessionRoute` accepts an `ephemeral` prop and conditionally hides durable-session controls.
4. Review `packages/app/src/pages/directory-layout.tsx` to pass the existing `ephemeral` state through to downstream page routes if needed.

## Open question for operator

- Should ephemeral mode have a separate credential chooser at session start, or should it inherit a session-bound default?
- If a restore hint is shown, is the session expected to survive only within the current tab, or across reloads via URL?
