import { createECDH, createHmac, createPrivateKey, sign } from "node:crypto";
import type { LightShowSigningKey, SignedLightShowMessage } from "@/lib/light-show-signing";

type Purpose = "state" | "hit";
const keys = new Map<string, LightShowSigningKey>();

/** Stable per-event key, derived from the server secret so nothing is stored. */
export function lightShowSigningKey(campaignId: string, purpose: Purpose): LightShowSigningKey {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret) throw new Error("Missing server key.");
  const id = `${purpose}:${campaignId}`;
  const known = keys.get(id);
  if (known) return known;
  const d = createHmac("sha256", secret).update(`hh-light-show-v1:${id}`).digest();
  d[0] = d[0]! & 0x7f; // Always below the curve order.
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(d);
  const point = ecdh.getPublicKey();
  const key = {
    x: point.subarray(1, 33).toString("base64url"),
    y: point.subarray(33, 65).toString("base64url"),
    d: d.toString("base64url"),
  };
  if (keys.size > 1000) keys.clear();
  keys.set(id, key);
  return key;
}

export function lightShowPublicKeys(campaignId: string) {
  const pub = ({ x, y }: LightShowSigningKey) => ({ x, y });
  return { state: pub(lightShowSigningKey(campaignId, "state")), hit: pub(lightShowSigningKey(campaignId, "hit")) };
}

export function signLightShowOnServer(campaignId: string, event: Purpose, payload: unknown): SignedLightShowMessage {
  const body = JSON.stringify({ event, payload });
  const key = createPrivateKey({ key: { kty: "EC", crv: "P-256", ...lightShowSigningKey(campaignId, event) }, format: "jwk" });
  const sig = sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" });
  return { body, sig: sig.toString("base64") };
}
