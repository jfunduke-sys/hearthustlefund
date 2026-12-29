import {
  isLegacyNumericJoinCode,
  isValidTeamJoinCodeFormat,
  normalizeTeamJoinCode,
  parseStudentPassPayload,
} from "@heart-and-hustle/shared";

export type ParsedJoinPayload = {
  code?: string;
  slug?: string;
  preferPayment?: boolean;
};

function toApiJoinSegment(code: string): string {
  if (isLegacyNumericJoinCode(code)) {
    return code.replace(/\D/g, "").slice(0, 6);
  }
  return normalizeTeamJoinCode(code);
}

function looksLikeJoinLink(value: string): boolean {
  return (
    /^https?:\/\//i.test(value) ||
    /^heartandhustle:/i.test(value) ||
    value.includes("/")
  );
}

/** Parse a typed code, pasted join link, or scanned QR payload. */
export function parseJoinPayload(raw: string | null | undefined): ParsedJoinPayload {
  const value = raw?.trim() ?? "";
  if (!value) return {};

  const studentCode = parseStudentPassPayload(value);
  if (studentCode) return { code: studentCode, preferPayment: true };

  if (!looksLikeJoinLink(value)) {
    if (isValidTeamJoinCodeFormat(value) || isLegacyNumericJoinCode(value)) {
      return { code: toApiJoinSegment(value) };
    }
    return {};
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value)
    ? value
    : `https://${value.replace(/^\/+/, "")}`;
  const asUrl = withScheme.replace(/^heartandhustle:\/\//i, "https://");
  try {
    const parsed = new URL(asUrl);
    const hostPath = `${parsed.hostname}${parsed.pathname}`.replace(/^\/+/, "/");
    const isPayJoin =
      parsed.hostname === "pay-join" ||
      hostPath.startsWith("/pay/join/") ||
      parsed.pathname.startsWith("/pay/join/");
    const q = parsed.searchParams.get("code");
    if (q) {
      const n = normalizeTeamJoinCode(q);
      if (isValidTeamJoinCodeFormat(n) || isLegacyNumericJoinCode(q)) {
        return isPayJoin
          ? { code: toApiJoinSegment(q), preferPayment: true }
          : { code: toApiJoinSegment(q) };
      }
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parsed.hostname === "pay-join" && parts[0]) {
      const seg = parts[0];
      if (isValidTeamJoinCodeFormat(seg) || isLegacyNumericJoinCode(seg)) {
        return { code: toApiJoinSegment(seg), preferPayment: true };
      }
    }
    if (parsed.hostname === "join" && parts[0]) {
      const seg = parts[0];
      if (isValidTeamJoinCodeFormat(seg) || isLegacyNumericJoinCode(seg)) {
        return { code: toApiJoinSegment(seg) };
      }
      return { slug: seg };
    }
    if (parts[0] === "pay" && parts[1] === "join" && parts[2]) {
      const seg = parts[2];
      if (isValidTeamJoinCodeFormat(seg) || isLegacyNumericJoinCode(seg)) {
        return { code: toApiJoinSegment(seg), preferPayment: true };
      }
    }
    if (parts[0] === "join" && parts[1]) {
      const seg = parts[1];
      if (isValidTeamJoinCodeFormat(seg) || isLegacyNumericJoinCode(seg)) {
        return { code: toApiJoinSegment(seg) };
      }
      return { slug: seg };
    }
  } catch {
    /* ignore */
  }
  return {};
}

export function isJoinLinkInput(value: string): boolean {
  return looksLikeJoinLink(value.trim());
}
