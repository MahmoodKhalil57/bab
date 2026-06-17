import { Button } from "@opencode-ai/ui/button"
import { useDialog } from "@opencode-ai/ui/context/dialog"
import { ProviderIcon } from "@opencode-ai/ui/provider-icon"
import { Tag } from "@opencode-ai/ui/tag"
import { showToast } from "@opencode-ai/ui/toast"
import { type Component, createMemo, For, Show } from "solid-js"
import { popularProviders, useProviders } from "@/hooks/use-providers"
import { SettingsList } from "@/components/settings-list"
import {
  type Credential,
  credentialsByProvider,
  credentialsSignal,
  displayNameForProvider,
  iconIdForProvider,
  removeCredential,
  setActivated,
  SYNTHETIC_PROVIDER_META,
} from "./credentials"
import { detachAuthFromSession } from "./sanad-auth"
import { DialogAddCredential } from "./dialog-add-credential"

function tierBadge(c: Credential): string | null {
  // Cooldown surfacing: if a credential errored recently, show that.
  if (c.cooldownUntil && c.cooldownUntil > Date.now()) {
    const sec = Math.ceil((c.cooldownUntil - Date.now()) / 1000)
    return `cooldown ${sec}s`
  }
  if (c.expiresAt && c.expiresAt < Date.now()) return "expired"
  return null
}

export const SettingsCredentials: Component = () => {
  const dialog = useDialog()
  const providers = useProviders()

  const grouped = createMemo(() => {
    // Re-evaluate when the credentials signal changes
    void credentialsSignal()
    return credentialsByProvider()
  })

  const providerName = (id: string): string => {
    const found = providers.all().find((p) => p.id === id)
    return displayNameForProvider(id, found?.name)
  }

  const remove = async (c: Credential) => {
    if (c.sanadSessionId) {
      await detachAuthFromSession(c.sanadSessionId).catch(() => undefined)
    }
    removeCredential(c.id)
    showToast({ variant: "success", title: `${c.label} removed` })
  }

  const openAdd = (defaultProvider?: string) => {
    dialog.show(() => <DialogAddCredential defaultProvider={defaultProvider} />)
  }

  // Surface SYNTHETIC_PROVIDER_META entries (OAuth-only providers like
  // chatgpt-plus that aren't in models.dev) at the top of the popular list.
  const popularList = [...Object.keys(SYNTHETIC_PROVIDER_META), ...popularProviders]
  const popular = createMemo(() => {
    const all = providers.all()
    const byId = new Map(all.map((p) => [p.id, p]))
    const items: Array<{ id: string; name: string; models?: Record<string, unknown>; description?: string }> = []
    for (const id of popularList) {
      const real = byId.get(id)
      if (real) {
        items.push(real as never)
        continue
      }
      const synth = SYNTHETIC_PROVIDER_META[id]
      if (synth) items.push({ id, name: synth.name, description: synth.description })
    }
    return items
  })

  return (
    <div class="flex flex-col h-full overflow-y-auto no-scrollbar px-4 pb-10 sm:px-10 sm:pb-10">
      <div class="sticky top-0 z-10 bg-[linear-gradient(to_bottom,var(--surface-stronger-non-alpha)_calc(100%_-_24px),transparent)]">
        <div class="flex flex-col gap-1 pt-6 pb-6 max-w-[720px]">
          <h2 class="text-16-medium text-text-strong">Providers</h2>
          <p class="text-13-regular text-text-weak">
            Connect multiple accounts per provider — each gets a dedicated Sanad session. Activate specific models per account in Settings → Models; pick a tier mode or specific model in the composer.
          </p>
        </div>
      </div>

      <div class="flex flex-col gap-8 max-w-[720px]">
        <div class="flex flex-col gap-3">
          <h3 class="text-14-medium text-text-strong">Connected accounts</h3>
          <Show
            when={Object.keys(grouped()).length > 0}
            fallback={
              <div class="py-4 text-13-regular text-text-weak">
                No accounts connected yet — pick a provider below to add your first.
              </div>
            }
          >
            <For each={Object.entries(grouped())}>
              {([providerId, list]) => (
                <div class="flex flex-col">
                  <div class="flex items-center justify-between pb-2">
                    <div class="flex items-center gap-3">
                      <ProviderIcon id={iconIdForProvider(providerId)} class="size-5 shrink-0 icon-strong-base" />
                      <span class="text-14-medium text-text-strong">{providerName(providerId)}</span>
                      <Tag>{list.length} {list.length === 1 ? "account" : "accounts"}</Tag>
                    </div>
                    <Button
                      size="small"
                      variant="ghost"
                      icon="plus-small"
                      onClick={() => openAdd(providerId)}
                    >
                      Add another
                    </Button>
                  </div>
                  <SettingsList>
                    <For each={list}>
                      {(c) => {
                        const badge = tierBadge(c)
                        return (
                          <div class="group flex flex-wrap items-center justify-between gap-4 min-h-14 py-3 border-b border-border-weak-base last:border-none">
                            <div class="flex items-center gap-3 min-w-0">
                              <span class="text-14-medium text-text-strong truncate">{c.label}</span>
                              <span class="text-12-mono text-text-weak truncate">{c.redactedPreview}</span>
                              <Show when={badge}>
                                <Tag>{badge!}</Tag>
                              </Show>
                              <Show when={!c.activated}>
                                <Tag>paused</Tag>
                              </Show>
                            </div>
                            <div class="flex items-center gap-2">
                              <Button
                                size="small"
                                variant="ghost"
                                onClick={() => setActivated(c.id, !c.activated)}
                              >
                                {c.activated ? "Pause" : "Activate"}
                              </Button>
                              <Button size="small" variant="ghost" onClick={() => void remove(c)}>
                                Remove
                              </Button>
                            </div>
                          </div>
                        )
                      }}
                    </For>
                  </SettingsList>
                </div>
              )}
            </For>
          </Show>
        </div>

        <div class="flex flex-col gap-3">
          <h3 class="text-14-medium text-text-strong">Popular providers</h3>
          <p class="text-12-regular text-text-weak">
            Click Connect to add an account — you can add the same provider multiple times under different labels.
          </p>
          <SettingsList>
            <For each={popular()}>
              {(p) => {
                const accountCount = () => {
                  void credentialsSignal()
                  return grouped()[p.id]?.length ?? 0
                }
                return (
                  <div class="flex flex-wrap items-center justify-between gap-4 min-h-16 py-3 border-b border-border-weak-base last:border-none">
                    <div class="flex flex-col min-w-0">
                      <div class="flex items-center gap-x-3">
                        <ProviderIcon id={iconIdForProvider(p.id)} class="size-5 shrink-0 icon-strong-base" />
                        <span class="text-14-medium text-text-strong">{p.name}</span>
                        <Show when={accountCount() > 0}>
                          <Tag>{accountCount()} connected</Tag>
                        </Show>
                      </div>
                      <Show when={(p as { description?: string }).description}>
                        <span class="text-12-regular text-text-weak pl-8">{(p as { description?: string }).description}</span>
                      </Show>
                    </div>
                    <Button
                      size="large"
                      variant={accountCount() > 0 ? "ghost" : "secondary"}
                      icon="plus-small"
                      onClick={() => openAdd(p.id)}
                    >
                      {accountCount() > 0 ? "Add another" : "Connect"}
                    </Button>
                  </div>
                )
              }}
            </For>
            <div class="flex flex-wrap items-center justify-between gap-4 min-h-16 py-3">
              <div class="flex items-center gap-x-3">
                <ProviderIcon id="synthetic" class="size-5 shrink-0 icon-strong-base" />
                <span class="text-14-medium text-text-strong">Other provider</span>
                <span class="text-12-regular text-text-weak">Pick from full models.dev catalog</span>
              </div>
              <Button size="large" variant="ghost" icon="plus-small" onClick={() => openAdd()}>
                Add credential
              </Button>
            </div>
          </SettingsList>
        </div>
      </div>
    </div>
  )
}
