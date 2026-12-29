import { createAdminClient } from "@/lib/supabase/admin";

export type ParticipantProfile = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  emailCopiesEnabled: boolean;
};

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0] ?? "", lastName: "" };
  return {
    firstName: parts[0] ?? "",
    lastName: parts.slice(1).join(" "),
  };
}

function metadataName(meta: Record<string, unknown> | undefined): {
  firstName: string;
  lastName: string;
} {
  if (!meta) return { firstName: "", lastName: "" };
  const first =
    typeof meta.first_name === "string" ? meta.first_name.trim() : "";
  const last = typeof meta.last_name === "string" ? meta.last_name.trim() : "";
  if (first || last) return { firstName: first, lastName: last };
  const full =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    "";
  return splitName(full);
}

export async function loadParticipantProfile(user: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): Promise<ParticipantProfile> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("participant_profiles")
    .select("first_name, last_name, avatar_url, email_copies_enabled")
    .eq("user_id", user.id)
    .maybeSingle();

  const fromMeta = metadataName(user.user_metadata);
  let firstName = String(data?.first_name ?? "").trim() || fromMeta.firstName;
  let lastName = String(data?.last_name ?? "").trim() || fromMeta.lastName;

  if (!firstName && !lastName) {
    const { data: athlete } = await admin
      .from("athletes")
      .select("full_name")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const split = splitName(String(athlete?.full_name ?? ""));
    firstName = split.firstName;
    lastName = split.lastName;
  }

  if (!firstName && !lastName) {
    const { data: part } = await admin
      .from("payment_campaign_participants")
      .select("full_name")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const split = splitName(String(part?.full_name ?? ""));
    firstName = split.firstName;
    lastName = split.lastName;
  }

  return {
    userId: user.id,
    email: String(user.email ?? "").trim(),
    firstName,
    lastName,
    avatarUrl:
      typeof data?.avatar_url === "string" && data.avatar_url.trim()
        ? data.avatar_url.trim()
        : null,
    emailCopiesEnabled: data?.email_copies_enabled === true,
  };
}

export async function upsertParticipantProfile(
  userId: string,
  patch: {
    firstName?: string;
    lastName?: string;
    avatarUrl?: string | null;
    emailCopiesEnabled?: boolean;
  }
): Promise<void> {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("participant_profiles")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();

  const row: Record<string, unknown> = {
    user_id: userId,
    updated_at: new Date().toISOString(),
  };
  if (patch.firstName !== undefined) row.first_name = patch.firstName.trim();
  if (patch.lastName !== undefined) row.last_name = patch.lastName.trim();
  if (patch.avatarUrl !== undefined) row.avatar_url = patch.avatarUrl;
  if (patch.emailCopiesEnabled !== undefined) {
    row.email_copies_enabled = patch.emailCopiesEnabled;
  }

  if (existing) {
    const { error } = await admin
      .from("participant_profiles")
      .update(row)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await admin.from("participant_profiles").insert({
    user_id: userId,
    first_name: patch.firstName?.trim() || null,
    last_name: patch.lastName?.trim() || null,
    avatar_url: patch.avatarUrl ?? null,
    email_copies_enabled: patch.emailCopiesEnabled === true,
  });
  if (error) throw new Error(error.message);
}

export async function participantEmailCopiesEnabled(
  userId: string | null | undefined
): Promise<boolean> {
  if (!userId) return false;
  const admin = createAdminClient();
  const { data } = await admin
    .from("participant_profiles")
    .select("email_copies_enabled")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.email_copies_enabled === true;
}
