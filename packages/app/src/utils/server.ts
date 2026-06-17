import { createOpencodeClient } from "@opencode-ai/sdk/v2/client"
import { getServerBaseUrl } from "@/bab/sanad-auth"
import type { ServerConnection } from "@/context/server"

function getSanadToken() {
  return typeof localStorage !== "undefined" ? localStorage.getItem("sanad_jwt") : null
}

function appendEventToken(request: Request) {
  const token = getSanadToken()
  if (!token) return request

  const url = new URL(request.url)
  if (!url.pathname.endsWith("/global/event") && !url.pathname.endsWith("/event")) return request
  if (!url.searchParams.has("token")) url.searchParams.set("token", token)
  return new Request(url, request)
}

function appendAuthorization(request: Request, server: ServerConnection.HttpBase) {
  const headers = new Headers(request.headers)
  const token = getSanadToken()

  if (token) headers.set("Authorization", `Bearer ${token}`)
  else if (server.password && !headers.has("Authorization")) {
    headers.set("Authorization", `Basic ${btoa(`${server.username ?? "opencode"}:${server.password}`)}`)
  }

  return new Request(request, { headers })
}

export function createServerFetch(
  server: ServerConnection.HttpBase,
  upstreamFetch: typeof fetch = globalThis.fetch.bind(globalThis),
) {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init)
    return upstreamFetch(appendAuthorization(appendEventToken(request), server))
  }
}

export function createSdkForServer({
  server,
  ...config
}: Omit<NonNullable<Parameters<typeof createOpencodeClient>[0]>, "baseUrl"> & {
  server: ServerConnection.HttpBase
}) {
  const fetchWithSanadAuth = createServerFetch(server, config.fetch ?? globalThis.fetch.bind(globalThis))

  return createOpencodeClient({
    ...config,
    fetch: fetchWithSanadAuth,
    headers: {
      ...(config.headers instanceof Headers ? Object.fromEntries(config.headers.entries()) : config.headers),
    },
    baseUrl: getServerBaseUrl(),
  })
}
