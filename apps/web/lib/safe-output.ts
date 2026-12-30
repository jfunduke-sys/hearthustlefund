/** Keeps a post-login destination on this site. */
export function safeInternalPath(raw: string | null | undefined, fallback: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  // Browsers treat backslashes as slashes and drop tabs and newlines.
  if (/[\\\u0000-\u001f]/.test(raw)) return fallback;
  return raw;
}

/** One CSV cell. Text that a spreadsheet would run as a formula is neutralized. */
export function escapeCsv(value: string): string {
  let s = String(value ?? "");
  const plainNumber = /^[+-]?[\d\s().-]+$/.test(s);
  if (/^[=+\-@\t\r]/.test(s) && !plainNumber) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
