import { createSignal, type Component } from "solid-js"

export const NoSaveBanner: Component = () => {
  const [visible, setVisible] = createSignal(true)

  if (!visible()) return null

  return (
    <div
      role="status"
      aria-label="ephemeral session"
      style={{
        position: "sticky",
        top: "0",
        "z-index": "40",
        background: "#fef3c7",
        "border-bottom": "1px solid #fbbf24",
        padding: "0.5rem 1rem",
        "font-size": "0.875rem",
        color: "#92400e",
        display: "flex",
        "align-items": "center",
        "justify-content": "center",
        gap: "0.75rem",
      }}
    >
      <span style={{ flex: 1, "text-align": "center" }}>
        <strong>Ephemeral session</strong> — messages will not persist after this browser tab closes.
      </span>
      <button
        type="button"
        aria-label="Dismiss banner"
        onClick={() => setVisible(false)}
        style={{
          appearance: "none",
          border: "none",
          background: "transparent",
          color: "#92400e",
          cursor: "pointer",
          "font-size": "1rem",
          "font-weight": "700",
          "line-height": "1",
        }}
      >
        ×
      </button>
    </div>
  )
}
