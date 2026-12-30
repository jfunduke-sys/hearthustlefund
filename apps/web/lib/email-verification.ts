import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { EMAIL_VERIFICATION_REQUIRED, eventRequiresVerifiedEmail, normalizeTicketReceiptEmail } from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";

/**
 * Supabase confirms every address automatically, so ownership is tracked here.
 * app_metadata.verified_email holds the address the owner proved they control.
 */
export class EmailVerificationError extends Error {
  constructor(message: string, public status = 400, public needsVerification = false) {
    super(message);
  }
}

export type VerifiableUser = { id: string; email?: string | null; app_metadata?: Record<string, unknown> | null };

const CODE_TTL_MS = 10 * 60 * 1000;
const PROOF_TTL_MS = 30 * 60 * 1000;
const MAX_GUESSES = 5;
const PER_EMAIL_HOUR = 6;
/** A whole school can share one network. */
const PER_IP_HOUR = 300;
const RESEND_WAIT_MS = 20 * 1000;

const norm = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();

export function requireEmail(raw: string | null | undefined): string {
  const email = normalizeTicketReceiptEmail(raw);
  if (!email) throw new EmailVerificationError("Enter a valid email.");
  return email;
}

function mac(value: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret) throw new Error("Missing server key.");
  return createHmac("sha256", secret).update(`hh-email-v1:${value}`).digest("base64url");
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function isEmailVerified(user: VerifiableUser | null | undefined): boolean {
  const email = norm(user?.email);
  return Boolean(email) && user?.app_metadata?.verified_email === email;
}

export const verifiedMetadata = (email: string) => ({ verified_email: norm(email), ticket_link_only: false });

export async function markEmailVerified(user: VerifiableUser): Promise<void> {
  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, {
    app_metadata: verifiedMetadata(user.email ?? ""),
  });
  if (error) throw new Error(error.message);
}

/** `fallbackUrl` helps people on an app version that cannot ask for a code. */
export function requireVerifiedEmail(user: VerifiableUser, fallbackUrl?: string): void {
  if (isEmailVerified(user)) return;
  throw new EmailVerificationError(
    fallbackUrl ? `${EMAIL_VERIFICATION_REQUIRED} If you are not asked for a code, open ${fallbackUrl}` : EMAIL_VERIFICATION_REQUIRED,
    403,
    true
  );
}

export async function findAccountIdByEmail(email: string): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc("find_auth_user_id_by_email", { p_email: norm(email) });
  if (error) throw new Error(error.message);
  return (data as string | null) || null;
}

/** Proof that the holder controls `email`, valid only for `scope`. */
export function issueEmailProof(email: string, scope: string, ttlMs = PROOF_TTL_MS): string {
  const body = Buffer.from(JSON.stringify({ e: norm(email), s: scope, x: Date.now() + ttlMs })).toString("base64url");
  return `${body}.${mac(`proof:${body}`)}`;
}

export function emailProofValid(proof: string | null | undefined, email: string | null | undefined, scope: string): boolean {
  if (!proof || !email || proof.length > 1000) return false;
  const [body, sig] = proof.split(".");
  if (!body || !sig || !same(sig, mac(`proof:${body}`))) return false;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as { e: string; s: string; x: number };
    return p.e === norm(email) && p.s === scope && p.x > Date.now();
  } catch {
    return false;
  }
}

/** The address a valid proof covers, or null. */
export function emailFromProof(proof: string | null | undefined, scope: string): string | null {
  if (!proof || proof.length > 1000) return null;
  try {
    const { e } = JSON.parse(Buffer.from(proof.split(".")[0], "base64url").toString()) as { e?: unknown };
    return typeof e === "string" && emailProofValid(proof, e, scope) ? e : null;
  } catch {
    return null;
  }
}

export async function sendEmailCode(input: { email: string; purpose: string; ip: string }): Promise<string> {
  const email = requireEmail(input.email);
  const admin = createAdminClient();
  const table = () => admin.from("email_verification_codes");
  const ipHash = createHash("sha256").update(input.ip || "unknown").digest("hex").slice(0, 32);
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const [mine, network] = await Promise.all([
    table().select("created_at").eq("email", email).gte("created_at", since).order("created_at", { ascending: false }),
    table().select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since),
  ]);
  if (mine.error || network.error) throw new Error((mine.error ?? network.error)!.message);
  const recent = mine.data ?? [];
  if (recent.length >= PER_EMAIL_HOUR || (network.count ?? 0) >= PER_IP_HOUR) {
    throw new EmailVerificationError("Too many codes were requested. Wait an hour and try again.", 429);
  }
  if (recent[0] && Date.now() - Date.parse(recent[0].created_at as string) < RESEND_WAIT_MS) {
    throw new EmailVerificationError("We just sent a code. Wait a few seconds before asking for another.", 429);
  }

  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { error } = await table().insert({
    id,
    email,
    purpose: input.purpose,
    code_hash: mac(`code:${id}:${code}`),
    ip_hash: ipHash,
    expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
  });
  if (error) throw new Error(error.message);

  const sent = await sendTransactionalEmail({
    to: email,
    subject: `${code} is your Heart & Hustle code`,
    text: `Your Heart & Hustle verification code is ${code}.\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email.`,
    html: `<p>Your Heart &amp; Hustle verification code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It expires in 10 minutes. If you did not ask for it, you can ignore this email.</p>`,
  });
  if (!sent.ok) {
    await table().delete().eq("id", id);
    throw new EmailVerificationError("We could not send the code. Check the address and try again.", 502);
  }
  if (Math.random() < 0.02) {
    await table().delete().lt("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  }
  return id;
}

/** Consumes a code and returns the address and purpose it proved. */
export async function checkEmailCode(id: string, code: string): Promise<{ email: string; purpose: string }> {
  const expired = new EmailVerificationError("That code has expired. Ask for a new one.");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw expired;
  const admin = createAdminClient();
  const { data: hash, error } = await admin.rpc("use_email_code_attempt", { p_id: id, p_max: MAX_GUESSES });
  if (error) throw new Error(error.message);
  if (!hash) throw expired;
  if (!same(String(hash), mac(`code:${id}:${code.replace(/\s/g, "")}`))) {
    throw new EmailVerificationError("That code is not right. Check your email and try again.");
  }
  const { data, error: useErr } = await admin
    .from("email_verification_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("id", id)
    .is("used_at", null)
    .select("email, purpose");
  if (useErr) throw new Error(useErr.message);
  const row = data?.[0];
  if (!row) throw expired;
  return { email: row.email as string, purpose: row.purpose as string };
}

export async function loadVerifiedEmailSetting(by: "id" | "join_code", value: string) {
  const { data, error } = await createAdminClient()
    .from("payment_campaigns")
    .select("id, title, kind, amount_due, max_tickets, require_verified_email, join_code")
    .eq(by, value)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data
    ? { id: data.id as string, title: (data.title as string) || "Event", required: eventRequiresVerifiedEmail(data) }
    : null;
}
