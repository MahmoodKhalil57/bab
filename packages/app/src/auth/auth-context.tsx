import { createContext, createEffect, createSignal, type ParentProps, useContext } from "solid-js"

const TOKEN_KEY = "sanad_jwt"
const SANAD_URL = (import.meta.env.VITE_SANAD_URL as string | undefined) ?? "http://localhost:4096"

type AuthUser = { id: string; email?: string }

export type AuthState = {
  token: () => string | null
  setToken: (t: string | null) => void
  user: () => AuthUser | null
  logout: () => void
}

const AuthContext = createContext<AuthState>()

function readToken() {
  return typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null
}

function decodeUser(token: string): AuthUser | null {
  try {
    const encoded = token.split(".")[1]
    if (!encoded) return null
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/")
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=")
    const payload = JSON.parse(atob(padded)) as { sub?: unknown; email?: unknown }
    if (!payload.sub) return null
    return {
      id: String(payload.sub),
      email: typeof payload.email === "string" ? payload.email : undefined,
    }
  } catch {
    return null
  }
}

export function AuthProvider(props: ParentProps) {
  const initial = readToken()
  const [token, setTokenSignal] = createSignal<string | null>(initial)
  const [user, setUser] = createSignal<AuthUser | null>(initial ? decodeUser(initial) : null)

  const setToken = (nextToken: string | null) => {
    setTokenSignal(nextToken)

    if (typeof localStorage !== "undefined") {
      if (nextToken) localStorage.setItem(TOKEN_KEY, nextToken)
      else localStorage.removeItem(TOKEN_KEY)
    }

    setUser(nextToken ? decodeUser(nextToken) : null)
  }

  const logout = () => setToken(null)

  createEffect(() => {
    const currentToken = token()
    if (currentToken && !user()) {
      setToken(null)
    }
  })

  return <AuthContext.Provider value={{ token, setToken, user, logout }}>{props.children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>")
  return ctx
}

export async function apiFetch(authState: AuthState, path: string, init?: RequestInit): Promise<Response> {
  const token = authState.token()
  const headers = new Headers(init?.headers ?? undefined)

  if (token) headers.set("Authorization", `Bearer ${token}`)

  const res = await fetch(`${SANAD_URL}${path}`, { ...init, headers })
  if (res.status === 401) {
    authState.logout()
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.location.assign("/login")
    }
  }

  return res
}
