import type { PublicEventPass } from "@heart-and-hustle/shared";
import { createClient } from "@/lib/supabase/client";

export class MyApiError extends Error {
  constructor(message: string, public needsVerification = false) {
    super(message);
  }
}

/** Browser access to the same participant APIs the mobile app uses. */
export async function myApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  if (!session) throw new Error("Sign in again to continue.");
  const res = await fetch(path, {
    method,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new MyApiError(data.error || "Something went wrong. Try again.", data.needsVerification === true);
  return data as T;
}

export type MyMembership = {
  participantId: string;
  fullName: string;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  amountDue: number;
  amountPaid: number;
  paid: boolean;
  token: string | null;
  payUrl: string | null;
  billKind: string | null;
  campaignKind: string | null;
  admitCode: string | null;
  admitUrl: string | null;
  ticketStatus: string | null;
  complimentary: boolean;
  lightShowJoinCode: string | null;
  eventDate?: string | null;
  eventDateLabel?: string | null;
  eventEnded?: boolean;
  passes?: PublicEventPass[];
};

export type MyFundraiser = {
  athleteId: string;
  fullName: string;
  schoolName: string;
  teamName: string;
  schoolLogoUrl: string | null;
  teamLogoUrl: string | null;
  donateToken: string | null;
};

export const isMyEvent = (m: MyMembership) => m.campaignKind === "event" || m.billKind === "event_ticket";

/** The mobile API returns absolute links. Keep navigation on this site. */
export function localPath(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, "http://local");
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}
