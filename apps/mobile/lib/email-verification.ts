import { EMAIL_CODE_LENGTH } from "@heart-and-hustle/shared";
import { getApiBase, supabase } from "./supabase";

export type ApiError = Error & { needsVerification?: boolean };

export function apiError(message: string, needsVerification?: boolean): ApiError {
  const e: ApiError = new Error(message);
  e.needsVerification = needsVerification === true;
  return e;
}

export const needsVerification = (e: unknown) => (e as ApiError | null)?.needsVerification === true;

export const cleanEmailCode = (v: string) => v.replace(/\D/g, "").slice(0, EMAIL_CODE_LENGTH);

export async function emailApi<T>(body: Record<string, unknown>): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  const res = await fetch(`${getApiBase()}/api/email-verification`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(data.error || "Something went wrong. Try again.", data.needsVerification);
  return data as T;
}

/** Records waiting for this account to verify its email, from the last membership load. */
let pending = 0;
const listeners = new Set<() => void>();
export const getPendingEmailMatches = () => pending;
export function setPendingEmailMatches(n: number) {
  if (n === pending) return;
  pending = n;
  listeners.forEach((l) => l());
}
export function subscribePendingEmailMatches(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
