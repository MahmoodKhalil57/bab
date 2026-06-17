import { useDialog } from "@opencode-ai/ui/context/dialog"
import { ProviderIcon } from "@opencode-ai/ui/provider-icon"
import { Tag } from "@opencode-ai/ui/tag"
import { type Component, createMemo, createSignal, For, Show } from "solid-js"
import { useProviders } from "@/hooks/use-providers"
import { Button } from "@opencode-ai/ui/button"
import {
  activateModel,
  classifyModel,
  type Credential,
  credentialsSignal,
  deactivateModel,
  displayNameForProvider,
  iconIdForProvider,
  isModelActivated,
  modelCatalogProviderFor,
} from "./credentials"
import { DialogAddCredential } from "./dialog-add-credential"

type ModelRow = {
  modelId: string
  display: string
  contextK?: number
  costInput?: number
  costOutput?: number
}

function summariseModel(modelId: string, info: any): ModelRow {
  return {
    modelId,
    display: typeof info?.name === "string" && info.name ? info.name : modelId,
    contextK: typeof info?.limit?.context === "number" ? Math.round(info.limit.context / 1000) : undefined,
    costInput: typeof info?.cost?.input === "number" ? info.cost.input : undefined,
    costOutput: typeof info?.cost?.output === "number" ? info.cost.output : undefined,
  }
}

const tierColor: Record<string, string> = {
  smart: "text-text-strong",
  "smart-fast": "text-text-base",
  cheap: "text-text-weak",
  "cheap-fast": "text-text-weak",
}

export const SettingsModelsBab: Component = () => {
  const dialog = useDialog()
  const providers = useProviders()
  const [filter, setFilter] = createSignal("")

  const credentials = createMemo(() => credentialsSignal())

  const rowsForCredential = (cred: Credential): ModelRow[] => {
    // OAuth-only providers (chatgpt-plus) don't have their own models.dev
    // entry — the auth bundle shape differs but the model catalog is shared
    // with a real provider (chatgpt-plus → openai's catalog).
    const catalogProviderId = modelCatalogProviderFor(cred.provider)
    const provider = providers.all().find((p) => p.id === catalogProviderId)
    if (!provider) return []
    const f = filter().trim().toLowerCase()
    return Object.entries(provider.models)
      .map(([id, info]) => summariseModel(id, info))
      .filter((m) => !f || m.modelId.toLowerCase().includes(f) || m.display.toLowerCase().includes(f))
      .sort((a, b) => a.modelId.localeCompare(b.modelId))
  }

  const openAdd = () => dialog.show(() => <DialogAddCredential />)

  return (
    <div class="flex flex-col h-full overflow-y-auto no-scrollbar px-4 pb-10 sm:px-10 sm:pb-10">
      <div class="sticky top-0 z-10 bg-[linear-gradient(to_bottom,var(--surface-stronger-non-alpha)_calc(100%_-_24px),transparent)]">
        <div class="flex flex-col gap-1 pt-6 pb-4 max-w-[820px]">
          <h2 class="text-16-medium text-text-strong">Models</h2>
          <p class="text-13-regular text-text-weak">
            Activate the models you trust to use, per account. Activated models become available in chat — pick one explicitly or let one of the 5 tier modes route automatically.
          </p>
        </div>
        <div class="pb-4">
          <input
            class="w-full max-w-md bg-background-base border border-weak-base rounded px-3 py-2 text-13-regular"
            placeholder="Filter models…"
            value={filter()}
            onInput={(e) => setFilter((e.currentTarget as HTMLInputElement).value)}
          />
        </div>
      </div>

      <Show
        when={credentials().length > 0}
        fallback={
          <div class="flex flex-col items-start gap-3 py-10 max-w-[520px]">
            <div class="text-14-regular text-text-weak">
              No accounts connected yet. Add one to see its available models.
            </div>
            <Button size="large" variant="primary" icon="plus-small" onClick={openAdd}>
              Add credential
            </Button>
          </div>
        }
      >
        <div class="flex flex-col gap-8 max-w-[820px]">
          <For each={credentials()}>
            {(cred) => {
              const rows = rowsForCredential(cred)
              return (
                <div class="flex flex-col">
                  <div class="flex items-center justify-between pb-3 border-b border-border-weak-base">
                    <div class="flex items-center gap-3 min-w-0">
                      <ProviderIcon id={iconIdForProvider(cred.provider)} class="size-5 shrink-0 icon-strong-base" />
                      <span class="text-14-medium text-text-strong">{cred.label}</span>
                      <span class="text-12-mono text-text-weak">{cred.redactedPreview}</span>
                      <Show when={!cred.activated}>
                        <Tag>paused</Tag>
                      </Show>
                    </div>
                    <span class="text-12-regular text-text-weak">
                      {(cred.activatedModels?.length ?? 0)} / {rows.length} active
                    </span>
                  </div>
                  <Show
                    when={rows.length > 0}
                    fallback={
                      <div class="py-4 text-13-regular text-text-weak">
                        No models in this provider's catalog (or filter excludes all). Catalog is fetched from models.dev.
                      </div>
                    }
                  >
                    <ul class="flex flex-col">
                      <For each={rows}>
                        {(row) => {
                          const active = () => {
                            void credentialsSignal()
                            return isModelActivated(cred.id, row.modelId)
                          }
                          const tier = classifyModel(row.modelId)
                          return (
                            <li class="flex items-center justify-between gap-4 min-h-12 py-2 border-b border-border-weak-base last:border-none">
                              <div class="flex items-center gap-3 min-w-0">
                                <span class={`text-13-regular truncate ${tierColor[tier] ?? "text-text-base"}`}>
                                  {row.display}
                                </span>
                                <Tag>{tier}</Tag>
                                <Show when={row.contextK}>
                                  <span class="text-12-regular text-text-weak">{row.contextK}k ctx</span>
                                </Show>
                                <Show when={row.costInput !== undefined}>
                                  <span class="text-12-regular text-text-weak">
                                    ${row.costInput}/${row.costOutput} per M
                                  </span>
                                </Show>
                              </div>
                              <button
                                type="button"
                                class={`text-12-medium px-3 py-1 rounded border ${
                                  active()
                                    ? "border-strong-base text-text-strong"
                                    : "border-weak-base text-text-base hover:border-strong-base"
                                }`}
                                onClick={() =>
                                  active() ? deactivateModel(cred.id, row.modelId) : activateModel(cred.id, row.modelId)
                                }
                              >
                                {active() ? "Activated" : "Activate"}
                              </button>
                            </li>
                          )
                        }}
                      </For>
                    </ul>
                  </Show>
                </div>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}
