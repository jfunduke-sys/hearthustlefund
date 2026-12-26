import { getApiBase } from "./supabase";

export async function joinFundraiserAuthenticated(input: {
  accessToken: string;
  fundraiserId: string;
  fullName: string;
  teamName: string;
  jerseyNumber?: string | null;
}): Promise<{ alreadyJoined: boolean }> {
  const base = getApiBase();
  const res = await fetch(`${base}/api/mobile/fundraiser-join`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.accessToken}`,
    },
    body: JSON.stringify({
      fundraiserId: input.fundraiserId,
      fullName: input.fullName,
      teamName: input.teamName,
      jerseyNumber: input.jerseyNumber ?? null,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    alreadyJoined?: boolean;
  };
  if (!res.ok) {
    throw new Error(data.error || "Could not join this fundraiser.");
  }
  return { alreadyJoined: data.alreadyJoined === true };
}
