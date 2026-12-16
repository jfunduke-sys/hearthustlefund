const usDateOnly: Intl.DateTimeFormatOptions = {
  month: "long",
  day: "numeric",
  year: "numeric",
};

/**
 * Renders `YYYY-MM-DD` (or Date) as `MM/DD/YYYY` for compact US lists.
 * Uses UTC for date-only strings so the calendar day does not shift.
 */
export function formatShortUsDate(
  input: string | Date | null | undefined
): string {
  if (input == null || input === "") return "—";
  if (typeof input === "string") {
    const m = input.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[2]}/${m[3]}/${m[1]}`;
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return typeof input === "string" ? input : "—";
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const y = d.getUTCFullYear();
  return `${mo}/${day}/${y}`;
}

/** e.g. `03/28/2026 - 04/15/2026`, or a single date, or `—`. */
export function formatShortUsDateRange(
  start: string | Date | null | undefined,
  end: string | Date | null | undefined
): string {
  const a = start == null || start === "" ? null : formatShortUsDate(start);
  const b = end == null || end === "" ? null : formatShortUsDate(end);
  if (!a && !b) return "—";
  if (a && b) return `${a} - ${b}`;
  return (a ?? b) as string;
}

/**
 * Renders as "March 28, 2026". For `YYYY-MM-DD` from Postgres, uses UTC so the
 * calendar day does not shift by timezone.
 */
export function formatDisplayDate(input: string | Date | null | undefined): string {
  if (input == null || input === "") return "—";
  if (typeof input === "string") {
    const m = input.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]) - 1;
      const day = Number(m[3]);
      const d = new Date(Date.UTC(y, mo, day));
      return d.toLocaleDateString("en-US", { ...usDateOnly, timeZone: "UTC" });
    }
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return typeof input === "string" ? input : "—";
  return d.toLocaleDateString("en-US", usDateOnly);
}

/**
 * Renders as "March 28, 2026, 3:45 PM CDT" in America/Chicago (Illinois).
 * Avoids UTC/server-offset drift on SSR (e.g. Vercel).
 */
export function formatDisplayDateTime(
  input: string | Date | null | undefined
): string {
  if (input == null || input === "") return "—";
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return typeof input === "string" ? input : "—";
  return d.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
    timeZoneName: "short",
  });
}
