export const ORGANIZER_HOME = "/organizer";

export const ORGANIZER_NAV = [
  { href: ORGANIZER_HOME, label: "Organizer Home" },
  { href: "/org/events", label: "Events" },
  { href: "/org/payments", label: "Payment Campaigns" },
  { href: "/coach/dashboard", label: "Fundraisers" },
] as const;

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
const DETAIL = /^\/org\/payments\/c\/[^/]+$/;
const CREATE = /^\/org\/(events|payments)\/new$/;

/** Door check-in and the full-screen show controls keep their own focused screens. */
export function showsOrganizerNav(path: string): boolean {
  if (/\/(check-in|light-show)$/.test(path)) return false;
  return ["/organizer", "/org/events", "/org/payments", "/org/payouts", "/coach/dashboard", "/coach/new-fundraiser"].some(
    (base) => under(path, base)
  );
}

/** One step in the Back history. Only the editor and show views count as separate steps. */
export function organizerNavStep(path: string, search: string): string {
  if (!DETAIL.test(path)) return path;
  const q = new URLSearchParams(search);
  if (q.get("edit") === "1") return `${path}?edit=1`;
  if (q.get("show") === "1") return `${path}?show=1`;
  return path;
}

/** Records a visit. Returning to the previous step pops, so Back never bounces between two pages. */
export function recordOrganizerStep(trail: string[], step: string): string[] {
  const last = trail[trail.length - 1];
  if (last === step) return trail;
  if (trail[trail.length - 2] === step) return trail.slice(0, -1);
  // After creating something, Back skips the finished form.
  const kept = last && CREATE.test(last) && DETAIL.test(step) ? trail.slice(0, -1) : trail;
  return [...kept, step].slice(-30);
}

export function organizerSection(path: string, detailSection?: string | null): string | null {
  if (DETAIL.test(path)) return detailSection ?? null;
  if (path === ORGANIZER_HOME) return ORGANIZER_HOME;
  if (under(path, "/org/events") || under(path, "/organizer/past/events")) return "/org/events";
  if (under(path, "/org/payments") || under(path, "/organizer/past/payments")) return "/org/payments";
  if (under(path, "/coach") || under(path, "/organizer/past/fundraisers")) return "/coach/dashboard";
  return null;
}

/** Where Back goes, or null on Organizer Home when there is nowhere earlier. */
export function organizerBackTarget(trail: string[], step: string, detailSection?: string | null): string | null {
  const i = trail[trail.length - 1] === step ? trail.length - 2 : -1;
  if (i >= 0) return trail[i]!;
  const path = step.split("?")[0]!;
  if (path !== step) return path;
  if (path === ORGANIZER_HOME) return null;
  const section = organizerSection(path, detailSection);
  return section && section !== path && !path.startsWith("/organizer/") ? section : ORGANIZER_HOME;
}
