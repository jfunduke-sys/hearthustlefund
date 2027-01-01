import { getApiBase } from "./supabase";

export type ParticipantProfile = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  emailCopiesEnabled: boolean;
};

export type ParticipantFundraiser = {
  athleteId: string;
  fullName: string;
  fundraiserId: string;
  schoolName: string;
  teamName: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  schoolLogoUrl: string | null;
  teamLogoUrl: string | null;
  donateToken: string | null;
};

async function authedJson<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchParticipantProfile(
  accessToken: string
): Promise<ParticipantProfile> {
  const data = await authedJson<{ profile: ParticipantProfile }>(
    accessToken,
    "/api/mobile/participant-account"
  );
  return data.profile;
}

export async function saveParticipantProfile(
  accessToken: string,
  patch: {
    firstName?: string;
    lastName?: string;
    emailCopiesEnabled?: boolean;
  }
): Promise<ParticipantProfile> {
  const data = await authedJson<{ profile: ParticipantProfile }>(
    accessToken,
    "/api/mobile/participant-account",
    { method: "PATCH", body: JSON.stringify(patch) }
  );
  return data.profile;
}

export async function uploadParticipantAvatar(
  accessToken: string,
  imageBase64: string,
  contentType: string
): Promise<ParticipantProfile> {
  const data = await authedJson<{ profile: ParticipantProfile }>(
    accessToken,
    "/api/mobile/participant-account/avatar",
    {
      method: "POST",
      body: JSON.stringify({ imageBase64, contentType }),
    }
  );
  return data.profile;
}

export async function removeParticipantAvatar(
  accessToken: string
): Promise<ParticipantProfile> {
  const data = await authedJson<{ profile: ParticipantProfile }>(
    accessToken,
    "/api/mobile/participant-account/avatar",
    { method: "DELETE" }
  );
  return data.profile;
}

export async function updateParticipantCredentials(
  accessToken: string,
  input: {
    currentPassword: string;
    email?: string;
    newPassword?: string;
    codeId?: string;
    code?: string;
  }
): Promise<{ profile: ParticipantProfile; needsCode?: boolean; codeId?: string }> {
  return authedJson<{ profile: ParticipantProfile; needsCode?: boolean; codeId?: string }>(
    accessToken,
    "/api/mobile/participant-account/credentials",
    { method: "POST", body: JSON.stringify({ ...input, supportsCode: true }) }
  );
}

export async function deleteParticipantAccount(
  accessToken: string,
  currentPassword: string
): Promise<void> {
  await authedJson<{ ok: boolean }>(
    accessToken,
    "/api/mobile/participant-account/delete",
    {
      method: "POST",
      body: JSON.stringify({ currentPassword }),
    }
  );
}

export async function fetchParticipantFundraisers(
  accessToken: string
): Promise<ParticipantFundraiser[]> {
  const data = await authedJson<{ fundraisers: ParticipantFundraiser[] }>(
    accessToken,
    "/api/mobile/participant-fundraisers"
  );
  return data.fundraisers ?? [];
}
