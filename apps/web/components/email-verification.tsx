"use client";

import { useState } from "react";
import { EMAIL_CODE_LENGTH } from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export class EmailApiError extends Error {
  constructor(message: string, public needsVerification = false) {
    super(message);
  }
}

export async function emailApi<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/email-verification", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new EmailApiError(data.error || "Something went wrong. Try again.", data.needsVerification === true);
  return data as T;
}

export const cleanEmailCode = (v: string) => v.replace(/\D/g, "").slice(0, EMAIL_CODE_LENGTH);

/** Sends a one-time code and checks it. Renders its own form. */
export function EmailVerification({
  kind,
  target = "",
  email: initialEmail = "",
  fixedEmail = false,
  intro,
  onVerified,
  onExistingAccount,
  onCancel,
  bare = false,
}: {
  kind: "student" | "event" | "ticket" | "account";
  target?: string;
  email?: string;
  fixedEmail?: boolean;
  intro?: string;
  onVerified: (email: string, proof: string) => void | Promise<void>;
  onExistingAccount?: (email: string) => void;
  onCancel?: () => void;
  bare?: boolean;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [id, setId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const address = email.trim().toLowerCase();
  const fixed = fixedEmail || kind === "account";

  async function run(fn: () => Promise<void>) {
    setError(null);
    setNote(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const send = (again = false) =>
    run(async () => {
      const r = await emailApi<{ next: "code" | "signin" | "done"; id?: string }>({
        action: "start",
        target: { kind, ref: target },
        email: address,
      });
      if (r.next === "signin") return onExistingAccount?.(address);
      if (r.next === "done") return onVerified(address, "");
      setId(r.id ?? null);
      setCode("");
      if (again) setNote("We sent a new code.");
    });

  const check = () =>
    run(async () => {
      if (code.length !== EMAIL_CODE_LENGTH) throw new Error(`Enter the ${EMAIL_CODE_LENGTH}-digit code.`);
      const r = await emailApi<{ proof?: string }>({ action: "check", id, code });
      await onVerified(address, r.proof ?? "");
    });

  const link = "text-sm text-hh-primary underline";
  return (
    <form
      className={bare ? "space-y-4" : "space-y-4 rounded-xl border bg-white p-5"}
      onSubmit={(e) => {
        e.preventDefault();
        void (id ? check() : send());
      }}
    >
      {id ? (
        <>
          <p className="text-sm text-slate-700">
            We sent a {EMAIL_CODE_LENGTH}-digit code to <strong>{address}</strong>. Check your spam folder if you don&apos;t see it.
          </p>
          <div>
            <Label htmlFor="verify-code">Verification code</Label>
            <Input id="verify-code" className="mt-1 text-lg tracking-widest" inputMode="numeric" autoComplete="one-time-code"
              autoFocus value={code} onChange={(e) => setCode(cleanEmailCode(e.target.value))} />
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-700">
            {intro ?? (kind === "account"
              ? `Confirm ${address} once with a code we email you.`
              : "Enter your email. We'll send you a code to confirm it.")}
          </p>
          {kind === "account" ? null : (
            <div>
              <Label htmlFor="verify-email">Email</Label>
              <Input id="verify-email" className="mt-1" type="email" required autoComplete="email" readOnly={fixed}
                value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          )}
        </>
      )}
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      {note ? <p className="text-sm text-emerald-700" role="status">{note}</p> : null}
      <Button type="submit" disabled={busy} className="w-full bg-hh-primary text-white hover:bg-hh-primary/90">
        {busy ? "One moment…" : id ? "Confirm code" : "Email me a code"}
      </Button>
      {id || onCancel ? (
        <div className="flex flex-wrap justify-between gap-2">
          {id ? <button type="button" className={link} disabled={busy} onClick={() => void send(true)}>Send a new code</button> : null}
          {id && !fixed ? (
            <button type="button" className={link} disabled={busy} onClick={() => { setId(null); setError(null); setNote(null); }}>
              Change email
            </button>
          ) : null}
          {onCancel ? <button type="button" className={link} disabled={busy} onClick={onCancel}>Back</button> : null}
        </div>
      ) : null}
    </form>
  );
}
