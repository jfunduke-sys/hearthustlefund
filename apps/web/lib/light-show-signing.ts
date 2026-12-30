/**
 * The live channel is public, so guest phones only obey signed messages.
 * The server signs state changes and the organizer's device signs beats.
 */
export type LightShowPublicKey = { x: string; y: string };
export type LightShowSigningKey = LightShowPublicKey & { d: string };
export type SignedLightShowMessage = { body: string; sig: string };

const ALGO = { name: "ECDSA", namedCurve: "P-256" };
const SIGN = { name: "ECDSA", hash: "SHA-256" };

function toBase64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode.apply(null, Array.from(new Uint8Array(bytes))));
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function importLightShowPublicKey(key: LightShowPublicKey | undefined): Promise<CryptoKey | null> {
  if (!key?.x || !key.y || !globalThis.crypto?.subtle) return null;
  try {
    return await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: key.x, y: key.y }, ALGO, false, ["verify"]);
  } catch {
    return null;
  }
}

export async function importLightShowSigningKey(key: LightShowSigningKey): Promise<CryptoKey> {
  return crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: key.x, y: key.y, d: key.d }, ALGO, false, ["sign"]);
}

export async function signLightShowMessage(key: CryptoKey, event: string, payload: unknown): Promise<SignedLightShowMessage> {
  const body = JSON.stringify({ event, payload });
  const sig = await crypto.subtle.sign(SIGN, key, new TextEncoder().encode(body));
  return { body, sig: toBase64(sig) };
}

/** The payload of a genuine message, or null. */
export async function openLightShowMessage(key: CryptoKey | null, event: string, raw: unknown): Promise<unknown | null> {
  const msg = raw as Partial<SignedLightShowMessage> | null;
  if (!key || typeof msg?.body !== "string" || typeof msg.sig !== "string") return null;
  if (msg.body.length > 8000 || msg.sig.length > 200) return null;
  try {
    const ok = await crypto.subtle.verify(SIGN, key, fromBase64(msg.sig), new TextEncoder().encode(msg.body));
    if (!ok) return null;
    const parsed = JSON.parse(msg.body) as { event?: string; payload?: unknown };
    return parsed.event === event ? parsed.payload ?? null : null;
  } catch {
    return null;
  }
}
