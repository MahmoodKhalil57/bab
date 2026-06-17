import type { Session } from "@opencode-ai/sdk/v2/client"

function isSession(value: unknown): value is Session {
  return !!value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string"
}

export function normalizeSessionList(value: unknown): Session[] {
  if (typeof value === "string") {
    try {
      return normalizeSessionList(JSON.parse(value))
    } catch {
      return []
    }
  }
  if (Array.isArray(value)) return value.filter(isSession)
  if (!value || typeof value !== "object") return []

  const item = value as { session?: unknown; sessions?: unknown }
  if (Array.isArray(item.sessions)) return item.sessions.filter(isSession)
  if (Array.isArray(item.session)) return item.session.filter(isSession)
  return []
}
