export const PARTNER_LABEL: Record<string, string> = { rotating: "Rotating partners", fixed: "Fixed partner" };
export const COURT_LABEL: Record<string, string> = { updown: "Up-and-down courts", mixer: "Mixer" };

export function formatSessionDate(d: string) {
  return new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
