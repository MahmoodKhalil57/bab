import { NoSaveBanner } from "@/components/NoSaveBanner"
import SessionRoute from "@/pages/session"

export default function EphemeralSessionRoute() {
  return (
    <>
      <NoSaveBanner />
      <SessionRoute ephemeral={true} />
    </>
  )
}
