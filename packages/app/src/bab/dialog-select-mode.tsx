import { Button } from "@opencode-ai/ui/button"
import { useDialog } from "@opencode-ai/ui/context/dialog"
import { Dialog } from "@opencode-ai/ui/dialog"
import { Icon } from "@opencode-ai/ui/icon"
import { ProviderIcon } from "@opencode-ai/ui/provider-icon"
import { type Component, createMemo, createSignal, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useProviders } from "@/hooks/use-providers"
import { useModels } from "@/context/models"
import {
  classifyModel,
  type Credential,
  credentialsSignal,
  iconIdForProvider,
  isFreeProvider,
  isModelDisabledForCredential,
  modelAttributes,
  modelCatalogProviderFor,
  sendModeSignal,
  setSendMode,
  type SendIntent,
  type Tier,
  TIER_DESCRIPTIONS,
} from "./credentials"
import { DialogAddCredential } from "./dialog-add-credential"

// Compact responsive picker. Three regions:
//   [HEADER + MODE PILLS]   — fixed; 5 pills in a single row + 1-line context
//   [SEARCH RULE]           — fixed
//   [TREE]                  — flex-1 + scroll; accounts grouped, free providers
//                              appear as their own nodes alongside credentials
//
// Designed to fit in a 22rem-tall modal without ever clipping the picker controls.

const FREE_PROVIDERS = ["opencode", "opencode-go"] as const
const FREE_PROVIDER_SET = new Set<string>(FREE_PROVIDERS)

const TIER_ORDER: Tier[] = ["auto", "cheap", "cheap-fast", "smart", "smart-fast"]

type TreeNode =
  | {
      kind: "credential"
      id: string // credential id
      credential: Credential
      catalogProviderId: string
      providerName: string
      rows: { modelId: string; name: string; tier: Tier }[]
    }
  | {
      kind: "free"
      id: string // synthetic id like "free:opencode-zen"
      providerId: string
      providerName: string
      rows: { modelId: string; name: string; tier: Tier }[]
    }

export const DialogSelectMode: Component = () => {
  const dialog = useDialog()
  const providers = useProviders()
  const models = useModels()
  const [filter, setFilter] = createSignal("")

  const current = () => sendModeSignal()
  const credentials = () => credentialsSignal()

  const tree = createMemo<TreeNode[]>(() => {
    const f = filter().trim().toLowerCase()
    const matchesFilter = (
      modelId: string,
      modelName: string,
      providerName: string,
      labelOrProviderId: string,
    ) => {
      if (!f) return true
      return (
        modelId.toLowerCase().includes(f) ||
        modelName.toLowerCase().includes(f) ||
        providerName.toLowerCase().includes(f) ||
        labelOrProviderId.toLowerCase().includes(f)
      )
    }

    const out: TreeNode[] = []

    // Credential-backed accounts first
    for (const cred of credentials()) {
      if (!cred.activated) continue
      const catalogProviderId = modelCatalogProviderFor(cred.provider)
      const provider = providers.all().find((p) => p.id === catalogProviderId)
      if (!provider) continue
      const rows: TreeNode["rows"] = []
      for (const [modelId, info] of Object.entries(provider.models)) {
        if (!models.visible({ providerID: catalogProviderId, modelID: modelId })) continue
        if (isModelDisabledForCredential(cred.id, modelId)) continue
        const name = (info as { name?: string }).name ?? modelId
        if (!matchesFilter(modelId, name, provider.name, cred.label)) continue
        rows.push({ modelId, name, tier: classifyModel(modelId) as Tier })
      }
      rows.sort((a, b) => a.name.localeCompare(b.name))
      if (rows.length === 0 && f) continue
      out.push({
        kind: "credential",
        id: cred.id,
        credential: cred,
        catalogProviderId,
        providerName: provider.name,
        rows,
      })
    }

    // Free providers (no auth needed): opencode-zen, opencode-go
    for (const id of FREE_PROVIDERS) {
      const provider = providers.all().find((p) => p.id === id)
      if (!provider) continue
      const rows: TreeNode["rows"] = []
      for (const [modelId, info] of Object.entries(provider.models)) {
        if (!models.visible({ providerID: id, modelID: modelId })) continue
        const name = (info as { name?: string }).name ?? modelId
        if (!matchesFilter(modelId, name, provider.name, id)) continue
        rows.push({ modelId, name, tier: classifyModel(modelId) as Tier })
      }
      rows.sort((a, b) => a.name.localeCompare(b.name))
      if (rows.length === 0 && f) continue
      out.push({
        kind: "free",
        id: `free:${id}`,
        providerId: id,
        providerName: provider.name,
        rows,
      })
    }

    return out
  })

  const totalActive = createMemo(() => tree().reduce((acc, n) => acc + n.rows.length, 0))
  const credentialActive = createMemo(() =>
    tree()
      .filter((n) => n.kind === "credential")
      .reduce((acc, n) => acc + n.rows.length, 0),
  )
  const freeActive = createMemo(() => totalActive() - credentialActive())

  // Default expansion rule: when ≤ 1 account exists, auto-expand. Otherwise
  // keep all collapsed so the tree stays compact. Filter forces expansion.
  const [expanded, setExpanded] = createStore<Record<string, boolean>>({})
  const isExpanded = (id: string): boolean => {
    if (filter().trim()) return true
    if (id in expanded) return expanded[id]!
    return tree().length === 1
  }
  const toggle = (id: string) => setExpanded(id, !isExpanded(id))

  const isPicked = (intent: SendIntent): boolean => {
    const cur = current()
    if (cur.kind !== intent.kind) return false
    if (cur.kind === "tier" && intent.kind === "tier") return cur.tier === intent.tier
    if (cur.kind === "pinned" && intent.kind === "pinned")
      return cur.credentialId === intent.credentialId && cur.modelId === intent.modelId
    return false
  }

  const pick = (intent: SendIntent) => {
    setSendMode(intent)
    dialog.close()
  }

  const openAdd = () => dialog.show(() => <DialogAddCredential />)

  const currentDescription = () => {
    const cur = current()
    if (cur.kind !== "tier") return null
    return TIER_DESCRIPTIONS[cur.tier]
  }

  return (
    // `fit` removes the dialog's hardcoded 512px height cap so we can size by
    // our own content + viewport. The Dialog container is `w-min(100vw-16px,640px)`
    // and our inner div takes `w-full` to fill it cleanly on every viewport.
    <Dialog title="" transition fit>
      <div class="flex flex-col w-full max-h-[min(85vh,36rem)]">
        {/* HEADER + MODE PILLS — single fixed pane */}
        <div class="flex flex-col gap-3 px-5 pt-4 pb-3">
          <div class="flex items-baseline justify-between gap-3">
            <div class="flex items-baseline gap-3 min-w-0">
              <span class="text-12-mono uppercase tracking-[0.22em] text-text-weak shrink-0">
                Compose
              </span>
              <h2 class="text-16-medium text-text-strong truncate">Pick a mode or model</h2>
            </div>
            <span class="text-12-mono uppercase tracking-[0.18em] text-text-weak whitespace-nowrap">
              {totalActive()}
              <span class="ml-1 opacity-60">active</span>
            </span>
          </div>

          {/* Mode pills — single row, scroll horizontally on overflow */}
          <div class="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5 no-scrollbar">
            <For each={TIER_ORDER}>
              {(tier) => {
                const intent: SendIntent = { kind: "tier", tier }
                const picked = () => isPicked(intent)
                return (
                  <button
                    type="button"
                    onClick={() => pick(intent)}
                    class={`shrink-0 px-3 h-8 rounded-full text-12-mono uppercase tracking-[0.15em] transition ${
                      picked()
                        ? "bg-text-strong text-background-base"
                        : "ring-1 ring-weak-base text-text-base hover:ring-strong-base hover:text-text-strong"
                    }`}
                  >
                    {tier}
                  </button>
                )
              }}
            </For>
          </div>

          {/* Single-line description for the selected tier */}
          <Show when={currentDescription()}>
            <p class="text-12-regular text-text-weak leading-snug">{currentDescription()}</p>
          </Show>
        </div>

        <div class="h-px bg-border-weak-base mx-5" />

        {/* SEARCH + section meta */}
        <div class="flex items-center gap-3 px-5 pt-3 pb-2">
          <div class="flex items-center gap-2 flex-1 rounded-md ring-1 ring-weak-base focus-within:ring-strong-base px-2.5 h-8 transition">
            <Icon name="magnifying-glass" size="small" class="text-icon-weak-base shrink-0" />
            <input
              type="text"
              class="flex-1 min-w-0 bg-transparent outline-none text-14-regular text-text-strong placeholder:text-text-weak"
              placeholder="Filter models or accounts…"
              value={filter()}
              onInput={(e) => setFilter((e.currentTarget as HTMLInputElement).value)}
            />
            <Show when={filter()}>
              <button
                type="button"
                class="text-12-mono uppercase tracking-[0.15em] text-text-weak hover:text-text-strong"
                onClick={() => setFilter("")}
              >
                clear
              </button>
            </Show>
          </div>
        </div>

        {/* TREE — only this region scrolls */}
        <div class="flex-1 min-h-0 overflow-y-auto px-5 pb-3">
          <Show
            when={tree().length > 0}
            fallback={
              <div class="flex flex-col items-start gap-2 rounded-md ring-1 ring-weak-base px-4 py-4 mt-1">
                <span class="text-12-mono uppercase tracking-[0.22em] text-text-weak">empty pool</span>
                <p class="text-14-regular text-text-base">
                  Connect an account, then enable models in Settings → Models.
                </p>
                <Button size="small" variant="secondary" icon="plus-small" onClick={openAdd}>
                  Connect an account
                </Button>
              </div>
            }
          >
            <ul class="flex flex-col rounded-md ring-1 ring-weak-base divide-y divide-border-weak-base overflow-hidden">
              <For each={tree()}>
                {(node, idx) => {
                  const open = () => isExpanded(node.id)
                  // Show a one-line caveat at the boundary between credential
                  // nodes and free nodes — informs the operator how the router
                  // treats free models (lower limits + safety scores).
                  const showFreeBoundary = () =>
                    node.kind === "free" &&
                    (idx() === 0 || tree()[idx() - 1]?.kind !== "free")
                  return (
                    <li class="flex flex-col">
                      <Show when={showFreeBoundary()}>
                        <div class="px-3 py-2 bg-surface-base/30 border-b border-border-weak-base">
                          <span class="text-12-mono uppercase tracking-[0.18em] text-text-weak">
                            free providers
                          </span>
                          <span class="text-12-regular text-text-weak ml-2">
                            shared infra · lower limits · prompts may be logged
                          </span>
                        </div>
                      </Show>
                      {/* Node header — clickable to expand/collapse */}
                      <button
                        type="button"
                        onClick={() => toggle(node.id)}
                        class="group flex items-center gap-2 px-3 py-2 text-left hover:bg-surface-base/50 transition min-w-0"
                      >
                        <Icon
                          name={open() ? "chevron-down" : "chevron-right"}
                          size="small"
                          class="text-icon-weak-base group-hover:text-icon-base shrink-0"
                        />
                        <ProviderIcon
                          id={iconIdForProvider(
                            node.kind === "credential" ? node.credential.provider : node.providerId,
                          )}
                          class="size-4 shrink-0 icon-base"
                        />
                        <span class="text-14-medium text-text-strong truncate min-w-0">
                          {node.kind === "credential" ? node.credential.label : node.providerName}
                        </span>
                        <span class="text-12-mono uppercase tracking-[0.15em] text-text-weak shrink-0">
                          {node.rows.length}
                        </span>
                        <Show when={node.kind === "free"}>
                          <span class="text-12-mono uppercase tracking-[0.15em] text-text-weak shrink-0">
                            free
                          </span>
                        </Show>
                        <div class="flex-1" />
                        <Show when={node.kind === "credential"}>
                          <Show when={(node as { credential: Credential }).credential.quota}>
                            {(q) => (
                              <span class="text-12-mono uppercase tracking-[0.15em] text-text-weak shrink-0">
                                {q().label ?? (q().percentRemaining !== undefined
                                  ? `${Math.round(q().percentRemaining! * 100)}%`
                                  : null)}
                              </span>
                            )}
                          </Show>
                        </Show>
                      </button>

                      {/* Expanded model rows */}
                      <Show when={open()}>
                        <ul class="flex flex-col border-t border-border-weak-base bg-surface-base/30">
                          <For each={node.rows}>
                            {(row) => {
                              const synthCredId =
                                node.kind === "credential" ? node.credential.id : node.id
                              const intent: SendIntent = {
                                kind: "pinned",
                                credentialId: synthCredId,
                                modelId: row.modelId,
                              }
                              const picked = () => isPicked(intent)
                              return (
                                <li>
                                  <button
                                    type="button"
                                    onClick={() => pick(intent)}
                                    class={`group relative w-full flex items-center gap-2 pl-9 pr-3 py-1.5 text-left transition min-w-0 ${
                                      picked() ? "bg-surface-base" : "hover:bg-surface-base/60"
                                    }`}
                                  >
                                    <span
                                      class={`absolute left-5 top-1.5 bottom-1.5 w-[2px] rounded-r ${
                                        picked()
                                          ? "bg-icon-strong-base"
                                          : "bg-border-weak-base group-hover:bg-icon-weak-base"
                                      }`}
                                    />
                                    <span class="text-14-regular text-text-strong truncate flex-1 min-w-0">
                                      {row.name}
                                    </span>
                                    <span class="text-12-mono uppercase tracking-[0.15em] text-text-weak shrink-0">
                                      {row.tier}
                                    </span>
                                  </button>
                                </li>
                              )
                            }}
                          </For>
                        </ul>
                      </Show>
                    </li>
                  )
                }}
              </For>
              <Show when={filter() && tree().length === 0}>
                <li class="px-4 py-4 text-center">
                  <span class="text-12-mono uppercase tracking-[0.18em] text-text-weak">
                    no matches for &ldquo;{filter()}&rdquo;
                  </span>
                </li>
              </Show>
            </ul>

            <Show when={freeActive() > 0 && credentialActive() > 0}>
              <p class="text-12-regular text-text-weak mt-3 px-1">
                {credentialActive()} from connected accounts · {freeActive()} from free providers.
              </p>
            </Show>
          </Show>
        </div>
      </div>
    </Dialog>
  )
}

// Compact label rendered next to the composer's mode-picker button.
export function describeIntent(
  intent: SendIntent,
  lookup: (id: string) => { label: string; provider: string } | undefined,
): string {
  if (intent.kind === "tier") return intent.tier
  // Free-provider pinned intents use a synthetic credentialId like "free:opencode-zen".
  if (intent.credentialId.startsWith("free:")) {
    return `${intent.modelId} · ${intent.credentialId.slice(5)} (free)`
  }
  const cred = lookup(intent.credentialId)
  if (!cred) return "select model"
  return `${intent.modelId} · ${cred.label}`
}
