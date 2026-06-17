import { onMount } from "solid-js"
import { useAuth } from "../auth/auth-context"

export function AuthCallback() {
  const auth = useAuth()

  onMount(() => {
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash
    const params = new URLSearchParams(hash)
    const token = params.get("token")

    if (token) {
      auth.setToken(token)
      window.history.replaceState(null, "", "/")
      window.location.href = "/"
      return
    }

    window.location.href = "/login"
  })

  return (
    <div class="min-h-screen flex items-center justify-center">
      <p class="font-mono text-[12px] text-muted-foreground">Completing sign-in...</p>
    </div>
  )
}
