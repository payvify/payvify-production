/** The guided tour's saved state per area, as stored in users.guided_tour_state. */
export type TourStateValue = "active" | "dismissed";

export function parseTourState(raw: string | null | undefined): Record<string, TourStateValue> {
  try {
    const parsed = JSON.parse(raw || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, TourStateValue> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if ((k === "dashboard" || k === "admin") && (v === "active" || v === "dismissed")) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function isTourDismissed(raw: string | null | undefined, area: "dashboard" | "admin"): boolean {
  return parseTourState(raw)[area] === "dismissed";
}
