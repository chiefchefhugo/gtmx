/** Tell the server a screen-only step of the demo guide happened. Fire and forget; never blocks the action. */
export function trackMilestone(key: "next_move" | "precall_brief" | "palette" | "brief_export") {
  try {
    void fetch("/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "event", key }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* offline: the step simply does not tick */
  }
}
