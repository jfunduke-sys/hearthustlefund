import { apiError } from "./email-verification";
import { getApiBase, supabase } from "./supabase";

export type StudentPassLookup = {
  code: string;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  unavailable: string | null;
  account: { email: string; name: string | null; verified?: boolean } | null;
  existingPassPath: string | null;
};

async function call<T>(path: string, body?: unknown): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers: Record<string, string> = {};
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(`${getApiBase()}${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(data.error || "Something went wrong. Try again.", data.needsVerification);
  return data as T;
}

export function lookupStudentPass(code: string) {
  return call<StudentPassLookup>(`/api/student-pass?code=${encodeURIComponent(code)}`);
}

export function claimStudentPass(input: { code: string; firstName?: string; lastName?: string }) {
  return call<{ passPath: string; alreadyClaimed: boolean }>("/api/student-pass", input);
}

/** Uses the same participant signup as other events. */
export function createStudentPassAccount(input: {
  code: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  proof: string | null;
}) {
  return call<{ ok: boolean }>("/api/public/payment-participant-signup", {
    joinCode: input.code,
    email: input.email,
    password: input.password,
    fullName: `${input.firstName} ${input.lastName}`,
    firstName: input.firstName,
    lastName: input.lastName,
    proof: input.proof,
    confirmAge13OrOlder: true,
  });
}
