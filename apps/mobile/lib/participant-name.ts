import { getSessionUser } from "./auth-user";
import {
  fetchAthleteViaWebApi,
  fetchLatestAthleteForUser,
} from "./athlete-profile";
import { fetchPaymentMemberships } from "./payment-campaign";
import { supabase } from "./supabase";

export function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0] ?? "", lastName: "" };
  return {
    firstName: parts[0] ?? "",
    lastName: parts.slice(1).join(" "),
  };
}

export function joinFullName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim();
}

function metadataName(meta: Record<string, unknown> | undefined): string {
  if (!meta) return "";
  const full =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    "";
  if (full) return full;
  const first =
    typeof meta.first_name === "string" ? meta.first_name.trim() : "";
  const last = typeof meta.last_name === "string" ? meta.last_name.trim() : "";
  return joinFullName(first, last);
}

/** Best available name for a signed-in participant. */
export async function loadSignedInParticipantName(): Promise<string | null> {
  const user = await getSessionUser();
  if (!user) return null;

  const fromMeta = metadataName(
    user.user_metadata as Record<string, unknown> | undefined
  );
  if (fromMeta) return fromMeta;

  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;
  if (token) {
    try {
      const memberships = await fetchPaymentMemberships(token);
      const membershipName = memberships
        .map((m) => m.fullName?.trim())
        .find((name) => Boolean(name));
      if (membershipName) return membershipName;
    } catch {
      /* fall through to athlete profile */
    }
  }

  const { athlete } = await fetchLatestAthleteForUser(user.id);
  if (typeof athlete?.full_name === "string" && athlete.full_name.trim()) {
    return athlete.full_name.trim();
  }

  if (token) {
    const api = await fetchAthleteViaWebApi(token);
    if (typeof api.athlete?.full_name === "string" && api.athlete.full_name.trim()) {
      return api.athlete.full_name.trim();
    }
  }

  return null;
}
