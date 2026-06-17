import { ProviderIcon } from "@opencode-ai/ui/provider-icon"
import { Switch } from "@opencode-ai/ui/switch"
import { Icon } from "@opencode-ai/ui/icon"
import { IconButton } from "@opencode-ai/ui/icon-button"
import { TextField } from "@opencode-ai/ui/text-field"
import { Tag } from "@opencode-ai/ui/tag"
import { type Component, createMemo, createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/context/language"
import { useModels } from "@/context/models"
import { useProviders } from "@/hooks/use-providers"
import { SettingsList } from "@/components/settings-list"
import {
  type Credential,
  credentialsSignal,
  iconIdForProvider,
  isModelDisabledForCredential,
  modelCatalogProviderFor,
  setModelDisabledForCredential,
} from "./credentials"

// Always-shown free/curated providers — render as a "Free providers" section
// at the bottom even when no credential is connected.
const FREE_PROVIDERS = ["opencode", "opencode-go"] as const

export const SettingsModelsBab: Component = () => {
  const language = useLanguage()
  const providers = useProviders()
  const models = useModels()
  const [filter, setFilter] = createSignal("")

  const sections = createMemo(() => {
    const f = filter().trim().toLowerCase()
    const matchesFilter = (modelId: string, modelName: string) =>
      !f || modelId.toLowerCase().includes(f) || modelName.toLowerCase().includes(f)

    type SectionRow = {
      modelId: string
      modelName: string
    }
    type CredentialSection = {
      kind: "credential"
      credential: Credential
      providerId: string
      providerName: string
      rows: SectionRow[]
    }
    type FreeSection = {
      kind: "free"
      providerId: string
      providerName: string
      rows: SectionRow[]
    }
    type Section = CredentialSection | FreeSection

    const out: Section[] = []
    const all = providers.all()

    // Per-credential sections.
    for (const cred of credentialsSignal()) {
      const catalogProviderId = modelCatalogProviderFor(cred.provider)
      const provider = all.find((p) => p.id === catalogProviderId)
      if (!provider) continue
      const rows: SectionRow[] = []
      for (const [id, info] of Object.entries(provider.models)) {
        const name = (info as { name?: string }).name ?? id
        if (matchesFilter(id, name)) rows.push({ modelId: id, modelName: name })
      }
      rows.sort((a, b) => a.modelName.localeCompare(b.modelName))
      if (rows.length === 0 && f) continue
      out.push({
        kind: "credential",
        credential: cred,
        providerId: catalogProviderId,
        providerName: provider.name,
        rows,
      })
    }

    // Free providers section (no credential needed).
    for (const id of FREE_PROVIDERS) {
      const provider = all.find((p) => p.id === id)
      if (!provider) continue
      const rows: SectionRow[] = []
      for (const [modelId, info] of Object.entries(provider.models)) {
        const name = (info as { name?: string }).name ?? modelId
        if (matchesFilter(modelId, name)) rows.push({ modelId, modelName: name })
      }
      rows.sort((a, b) => a.modelName.localeCompare(b.modelName))
      if (rows.length === 0 && f) continue
      out.push({ kind: "free", providerId: id, providerName: provider.name, rows })
    }

    return out
  })

  // Effective visibility for a (credential, model) pair: global useModels
  // visibility AND not in the credential's disabledModels list.
  const effectiveVisibility = (credentialId: string, providerId: string, modelId: string): boolean => {
    const globalVisible = models.visible({ providerID: providerId, modelID: modelId })
    if (!globalVisible) return false
    return !isModelDisabledForCredential(credentialId, modelId)
  }

  const toggleCredentialModel = (
    credentialId: string,
    providerId: string,
    modelId: string,
    nextEnabled: boolean,
  ) => {
    const globalVisible = models.visible({ providerID: providerId, modelID: modelId })
    if (nextEnabled) {
      // Turning ON: remove any disable override + ensure global visibility.
      setModelDisabledForCredential(credentialId, modelId, false)
      if (!globalVisible) models.setVisibility({ providerID: providerId, modelID: modelId }, true)
    } else {
      // Turning OFF: just disable for this credential. Don't touch the global
      // toggle (other credentials may still want it on).
      setModelDisabledForCredential(credentialId, modelId, true)
    }
  }

  const toggleFreeModel = (providerId: string, modelId: string, nextEnabled: boolean) => {
    models.setVisibility({ providerID: providerId, modelID: modelId }, nextEnabled)
  }

  return (
    <div class="flex flex-col h-full overflow-y-auto no-scrollbar px-4 pb-10 sm:px-10 sm:pb-10">
      <div class="sticky top-0 z-10 bg-[linear-gradient(to_bottom,var(--surface-stronger-non-alpha)_calc(100%_-_24px),transparent)]">
        <div class="flex flex-col gap-4 pt-6 pb-6 max-w-[720px]">
          <h2 class="text-16-medium text-text-strong">{language.t("settings.models.title")}</h2>
          <div class="flex items-center gap-2 px-3 h-9 rounded-lg bg-surface-base">
            <Icon name="magnifying-glass" class="text-icon-weak-base flex-shrink-0" />
            <TextField
              variant="ghost"
              type="text"
              value={filter()}
              onChange={(v: string) => setFilter(v)}
              placeholder={language.t("dialog.model.search.placeholder")}
              spellcheck={false}
              autocorrect="off"
              autocomplete="off"
              autocapitalize="off"
              class="flex-1"
            />
            <Show when={filter()}>
              <IconButton icon="circle-x" variant="ghost" onClick={() => setFilter("")} />
            </Show>
          </div>
        </div>
      </div>

      <div class="flex flex-col gap-8 max-w-[720px]">
        <Show
          when={sections().length > 0}
          fallback={
            <div class="py-12 text-center text-14-regular text-text-weak">
              {filter() ? "No models match your filter." : "No models — connect an account in Providers to start."}
            </div>
          }
        >
          <For each={sections()}>
            {(section) => (
              <div class="flex flex-col gap-1">
                <div class="flex items-center gap-2 pb-2">
                  <ProviderIcon
                    id={iconIdForProvider(section.kind === "credential" ? section.credential.provider : section.providerId)}
                    class="size-5 shrink-0 icon-strong-base"
                  />
                  <span class="text-14-medium text-text-strong">
                    {section.kind === "credential"
                      ? `${section.providerName} · ${section.credential.label}`
                      : section.providerName}
                  </span>
                  <Show when={section.kind === "free"}>
                    <Tag>free</Tag>
                  </Show>
                </div>
                <SettingsList>
                  <For each={section.rows}>
                    {(row) => (
                      <div class="flex flex-wrap items-center justify-between gap-4 py-3 border-b border-border-weak-base last:border-none">
                        <div class="min-w-0">
                          <span class="text-14-regular text-text-strong truncate block">{row.modelName}</span>
                        </div>
                        <div class="flex-shrink-0">
                          <Show
                            when={section.kind === "credential"}
                            fallback={
                              <Switch
                                checked={models.visible({ providerID: section.providerId, modelID: row.modelId })}
                                onChange={(checked) => toggleFreeModel(section.providerId, row.modelId, checked)}
                                hideLabel
                              >
                                {row.modelName}
                              </Switch>
                            }
                          >
                            <Switch
                              checked={effectiveVisibility(
                                (section as { credential: Credential }).credential.id,
                                section.providerId,
                                row.modelId,
                              )}
                              onChange={(checked) =>
                                toggleCredentialModel(
                                  (section as { credential: Credential }).credential.id,
                                  section.providerId,
                                  row.modelId,
                                  checked,
                                )
                              }
                              hideLabel
                            >
                              {row.modelName}
                            </Switch>
                          </Show>
                        </div>
                      </div>
                    )}
                  </For>
                </SettingsList>
              </div>
            )}
          </For>
        </Show>
      </div>
    </div>
  )
}
