import type { PublicEventPass } from "@heart-and-hustle/shared";
import { apiError, setPendingEmailMatches } from "./email-verification";
import { getApiBase } from "./supabase";

export type PaymentCampaignLookup = {
  product: "payment";
  campaignTitle: string;
  organizationName: string;
  programName: string;
  joinCode: string;
  amountDue: number;
  kind?: "payment" | "event";
  freeStudentPass?: boolean;
  doublePrice?: number | null;
  studentPassOffered?: boolean;
  requiresVerifiedEmail?: boolean;
};

export type PaymentMembership = {
  participantId: string;
  fullName: string;
  campaignId: string;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  amountDue: number;
  amountPaid: number;
  billStatus: string;
  paid: boolean;
  token: string | null;
  payUrl: string | null;
  qrUrl: string | null;
  billKind: string | null;
  proofCode: string | null;
  campaignKind?: string | null;
  admitCode?: string | null;
  admitUrl?: string | null;
  admitQrUrl?: string | null;
  ticketStatus?: string | null;
  complimentary?: boolean;
  lightShowEnabled?: boolean;
  lightShowJoinCode?: string | null;
  lightShowUrl?: string | null;
  eventDate?: string | null;
  eventDateLabel?: string | null;
  eventEnded?: boolean;
  /** Double ticket or Free Student passes, with absolute URLs. */
  passes?: PublicEventPass[];
};

export function isEventMembership(m: PaymentMembership): boolean {
  return m.campaignKind === "event" || m.billKind === "event_ticket";
}

export function payUrl(token: string) {
  return `${getApiBase()}/pay/${token}`;
}

export function payShareUrl(token: string) {
  return `${getApiBase()}/pay/${token}/share`;
}

export async function lookupPaymentCampaign(
  code: string
): Promise<PaymentCampaignLookup> {
  const base = getApiBase();
  const res = await fetch(
    `${base}/api/public/payment-campaign/${encodeURIComponent(code)}`
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
  } & Partial<PaymentCampaignLookup>;
  if (!res.ok) {
    throw new Error(data.error || "Payment campaign not found");
  }
  return data as PaymentCampaignLookup;
}

export async function signupPaymentParticipant(input: {
  joinCode: string;
  email: string;
  password: string;
  fullName: string;
  phone?: string | null;
  proof?: string | null;
}): Promise<{ token: string }> {
  const base = getApiBase();
  const res = await fetch(`${base}/api/public/payment-participant-signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      joinCode: input.joinCode,
      email: input.email,
      password: input.password,
      fullName: input.fullName,
      phone: input.phone ?? null,
      proof: input.proof ?? null,
      confirmAge13OrOlder: true,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    token?: string;
    needsVerification?: boolean;
  };
  if (!res.ok || !data.token) {
    throw apiError(data.error || "Could not create your account.", data.needsVerification);
  }
  return { token: data.token };
}

export async function joinPaymentCampaignAuthenticated(input: {
  accessToken: string;
  joinCode: string;
  fullName: string;
  phone?: string | null;
}): Promise<{ token: string; alreadyJoined?: boolean }> {
  const base = getApiBase();
  const res = await fetch(`${base}/api/mobile/payment-campaign-join`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.accessToken}`,
    },
    body: JSON.stringify({
      joinCode: input.joinCode,
      fullName: input.fullName,
      phone: input.phone ?? null,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    token?: string;
    needsVerification?: boolean;
    alreadyJoined?: boolean;
  };
  if (!res.ok || !data.token) {
    throw apiError(data.error || "Could not join payment campaign.", data.needsVerification);
  }
  return { token: data.token, alreadyJoined: data.alreadyJoined };
}

export async function fetchPaymentMemberships(
  accessToken: string
): Promise<PaymentMembership[]> {
  const base = getApiBase();
  const res = await fetch(`${base}/api/mobile/payment-participant`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    memberships?: PaymentMembership[];
    pendingEmailMatches?: number;
  };
  if (!res.ok) {
    throw new Error(data.error || "Could not load payment campaigns.");
  }
  setPendingEmailMatches(data.pendingEmailMatches ?? 0);
  return data.memberships ?? [];
}
