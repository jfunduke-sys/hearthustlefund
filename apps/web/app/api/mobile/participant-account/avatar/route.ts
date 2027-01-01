import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userFromBearer } from "@/lib/mobile-auth";
import {
  loadParticipantProfile,
  upsertParticipantProfile,
} from "@/lib/participant-account";

export const dynamic = "force-dynamic";

const MAX_BYTES = 1_500_000;

export async function POST(request: Request) {
  const auth = await userFromBearer(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const imageBase64 =
    raw && typeof raw === "object" && "imageBase64" in raw
      ? String((raw as { imageBase64?: unknown }).imageBase64 ?? "")
      : "";
  const contentType =
    raw && typeof raw === "object" && "contentType" in raw
      ? String((raw as { contentType?: unknown }).contentType ?? "image/jpeg")
      : "image/jpeg";

  const cleaned = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
  if (!cleaned) {
    return NextResponse.json({ error: "Choose a photo to upload." }, { status: 400 });
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(cleaned, "base64");
  } catch {
    return NextResponse.json({ error: "That photo could not be read." }, { status: 400 });
  }
  if (!bytes.length || bytes.length > MAX_BYTES) {
    return NextResponse.json(
      { error: "Use a smaller photo, under about 1.5 MB." },
      { status: 400 }
    );
  }

  const ext = contentType.includes("png")
    ? "png"
    : contentType.includes("webp")
      ? "webp"
      : "jpg";
  const path = `${auth.user.id}/avatar.${ext}`;
  const admin = createAdminClient();
  const { error: uploadErr } = await admin.storage
    .from("participant-avatars")
    .upload(path, bytes, {
      contentType: ext === "jpg" ? "image/jpeg" : `image/${ext}`,
      upsert: true,
    });
  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 400 });
  }

  const { data: pub } = admin.storage
    .from("participant-avatars")
    .getPublicUrl(path);
  const avatarUrl = `${pub.publicUrl}?v=${Date.now()}`;
  await upsertParticipantProfile(auth.user.id, { avatarUrl });
  const profile = await loadParticipantProfile({
    id: auth.user.id,
    email: auth.user.email,
    user_metadata: auth.user.user_metadata as Record<string, unknown>,
  });
  return NextResponse.json({ profile });
}

export async function DELETE(request: Request) {
  const auth = await userFromBearer(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminClient();
  const { data: files } = await admin.storage
    .from("participant-avatars")
    .list(auth.user.id);
  if (files?.length) {
    await admin.storage
      .from("participant-avatars")
      .remove(files.map((f) => `${auth.user.id}/${f.name}`));
  }
  await upsertParticipantProfile(auth.user.id, { avatarUrl: null });
  const profile = await loadParticipantProfile({
    id: auth.user.id,
    email: auth.user.email,
    user_metadata: auth.user.user_metadata as Record<string, unknown>,
  });
  return NextResponse.json({ profile });
}
