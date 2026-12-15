import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generateRandomTeamJoinCode,
  normalizeTeamJoinCode,
  isValidTeamJoinCodeFormat,
} from "@heart-and-hustle/shared";

export function normalizePaymentCampaignJoinCode(raw: string): string {
  return normalizeTeamJoinCode(raw);
}

export function isValidPaymentCampaignJoinCode(raw: string): boolean {
  return isValidTeamJoinCodeFormat(raw);
}

/** Allocates a unique 7-character join code for payment campaigns. */
export async function allocatePaymentCampaignJoinCode(
  admin: SupabaseClient
): Promise<string> {
  for (let attempt = 0; attempt < 64; attempt++) {
    const code = generateRandomTeamJoinCode();
    const { data } = await admin
      .from("payment_campaigns")
      .select("id")
      .eq("join_code", code)
      .maybeSingle();
    if (!data) return code;
  }
  throw new Error("Could not allocate a join code. Try again.");
}

export async function ensurePaymentCampaignJoinCode(
  admin: SupabaseClient,
  campaignId: string,
  existing: string | null | undefined
): Promise<string> {
  if (existing) return existing;
  const code = await allocatePaymentCampaignJoinCode(admin);
  const { error } = await admin
    .from("payment_campaigns")
    .update({ join_code: code })
    .eq("id", campaignId)
    .is("join_code", null);
  if (error) throw new Error(error.message);
  const { data: row } = await admin
    .from("payment_campaigns")
    .select("join_code")
    .eq("id", campaignId)
    .maybeSingle();
  return (row?.join_code as string | undefined) || code;
}
