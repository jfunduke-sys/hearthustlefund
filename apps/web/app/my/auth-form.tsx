"use client";

import { useState } from "react";
import Link from "next/link";
import {
  EXISTING_ACCOUNT_COPY,
  MY_EVENTS_PATH,
  NEW_PASSWORD_REQUIREMENT_COPY,
  PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY,
  PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR,
} from "@heart-and-hustle/shared";
import { createClient } from "@/lib/supabase/client";
import { MyApiError, myApi } from "@/lib/my-app-client";
import { EmailVerification } from "@/components/email-verification";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Mode = "create" | "password" | "otp";

export function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} className="mt-1" {...props} />
    </div>
  );
}

export default function MyAuthForm({
  ticket,
  startWith = "password",
  signedInEmail = null,
  next = "/my",
  initialEmail = "",
}: {
  ticket?: {
    token: string;
    firstName: string;
    lastName: string;
    email: string;
    needsVerifiedEmail?: boolean;
    lockedEmail?: string | null;
    proof?: string | null;
  };
  initialEmail?: string;
  startWith?: "create" | "password";
  signedInEmail?: string | null;
  next?: string;
}) {
  const [mode, setMode] = useState<Mode>(ticket ? startWith : "password");
  const [current, setCurrent] = useState(signedInEmail);
  const [firstName, setFirstName] = useState(ticket?.firstName ?? "");
  const [lastName, setLastName] = useState(ticket?.lastName ?? "");
  const [email, setEmail] = useState(ticket?.email ?? initialEmail);
  const [password, setPassword] = useState("");
  const [ageOk, setAgeOk] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [proof, setProof] = useState(ticket?.proof ?? null);
  const [verifying, setVerifying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setOtpSent(false);
    setOtp("");
  }

  async function run(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  async function finish(address: string) {
    if (!ticket) {
      window.location.assign(next);
      return;
    }
    setCurrent(address);
    try {
      await myApi("/api/ticket-account", "POST", { action: "save", token: ticket.token, proof });
    } catch (e) {
      if (!(e instanceof MyApiError && e.needsVerification)) throw e;
      setVerifying(true);
      setBusy(false);
      return;
    }
    window.location.assign(`${MY_EVENTS_PATH}?saved=1`);
  }

  const submit = () =>
    run(async () => {
      if (current) return finish(current);
      const auth = createClient().auth;
      const address = email.trim().toLowerCase();
      if (mode === "otp") {
        if (!otpSent) {
          const { error: e } = await auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
          if (e) throw e;
          setOtpSent(true);
          setBusy(false);
          return;
        }
        const { error: e } = await auth.verifyOtp({ email: address, token: otp.trim(), type: "email" });
        if (e) throw e;
      } else {
        if (mode === "create" && ticket) {
          if (password.length < 8) throw new Error(NEW_PASSWORD_REQUIREMENT_COPY);
          if (!ageOk) throw new Error(PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR);
          const res = await fetch("/api/ticket-account", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "create",
              token: ticket.token,
              proof,
              email: address,
              password,
              firstName: firstName.trim(),
              lastName: lastName.trim(),
              confirmAge13OrOlder: true,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.status === 409) setMode("password");
          if (data.needsVerification) {
            setProof(null);
            setBusy(false);
            return;
          }
          if (!res.ok) throw new Error(data.error || "Could not create your account.");
          setMode("password");
        }
        const { error: e } = await auth.signInWithPassword({ email: address, password });
        if (e) throw e;
      }
      await finish(address);
    });

  const link = "text-sm text-hh-primary underline";
  const label = current
    ? "Save to my account"
    : mode === "create"
      ? "Create account"
      : mode === "otp" && !otpSent
        ? "Email me a code"
        : ticket
          ? "Sign in and save ticket"
          : "Sign in";

  const locked = Boolean(ticket?.needsVerifiedEmail && (proof || ticket.lockedEmail));
  const tabs = ticket ? (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Account">
      <Button type="button" variant={mode === "create" ? "secondary" : "outline"}
        aria-pressed={mode === "create"} onClick={() => switchMode("create")}>Create account</Button>
      <Button type="button" variant={mode !== "create" ? "secondary" : "outline"}
        aria-pressed={mode !== "create"} onClick={() => switchMode("password")}>Sign in</Button>
    </div>
  ) : null;

  if (current && verifying) {
    return (
      <EmailVerification kind="account" email={current} onCancel={() => setVerifying(false)}
        onVerified={() => { setVerifying(false); void run(() => finish(current)); }} />
    );
  }
  if (!current && mode === "create" && ticket?.needsVerifiedEmail && !proof) {
    return (
      <div className="space-y-4 rounded-xl border bg-white p-5">
        {tabs}
        <EmailVerification bare kind="ticket" target={ticket.token} email={email} fixedEmail={Boolean(ticket.lockedEmail)}
          onVerified={(address, p) => { setEmail(address); setProof(p); }}
          onExistingAccount={(address) => { setEmail(address); switchMode("password"); setError(EXISTING_ACCOUNT_COPY); }} />
      </div>
    );
  }

  return (
    <form
      className="space-y-4 rounded-xl border bg-white p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {current ? (
        <p className="text-sm text-slate-700">
          Signed in as <strong>{current}</strong>
        </p>
      ) : (
        <>
          {tabs}
          {mode === "create" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="first-name" label="First name" required autoComplete="given-name" maxLength={60}
                value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              <Field id="last-name" label="Last name" required autoComplete="family-name" maxLength={60}
                value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
          ) : null}
          <Field id="email" label="Email" type="email" required autoComplete="email" readOnly={otpSent || (locked && (mode === "create" || Boolean(ticket?.lockedEmail)))}
            value={email} onChange={(e) => { setEmail(e.target.value); if (proof) setProof(null); }} />
          {mode === "otp" ? (
            otpSent ? (
              <Field id="otp" label="Code from your email" required inputMode="numeric" autoComplete="one-time-code"
                value={otp} onChange={(e) => setOtp(e.target.value)} />
            ) : null
          ) : (
            <div>
              <Field id="password" label="Password" type="password" required
                autoComplete={mode === "create" ? "new-password" : "current-password"}
                value={password} onChange={(e) => setPassword(e.target.value)} />
              {mode === "create" ? <p className="mt-1 text-xs text-slate-500">{NEW_PASSWORD_REQUIREMENT_COPY}</p> : null}
            </div>
          )}
          {mode === "create" ? (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} />
              {PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY}
            </label>
          ) : null}
        </>
      )}
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "One moment…" : label}
      </Button>
      {current ? (
        <button type="button" className={link} disabled={busy}
          onClick={() => void run(async () => {
            await createClient().auth.signOut({ scope: "local" });
            setCurrent(null);
            switchMode("password");
            setBusy(false);
          })}>
          Use a different account
        </button>
      ) : mode !== "create" ? (
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" className={link} onClick={() => switchMode(mode === "otp" ? "password" : "otp")}>
            {mode === "otp" ? "Use a password" : "Sign in with an email code"}
          </button>
          <Link href="/forgot-password" target="_blank" className={link}>Forgot password?</Link>
        </div>
      ) : null}
    </form>
  );
}
