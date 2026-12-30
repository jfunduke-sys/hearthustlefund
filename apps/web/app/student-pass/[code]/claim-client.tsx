"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  EXISTING_ACCOUNT_COPY,
  FREE_STUDENT_PASS_LABEL,
  NEW_PASSWORD_REQUIREMENT_COPY,
  PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY,
  PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR,
  STUDENT_ID_NOTE,
} from "@heart-and-hustle/shared";
import type { StudentPassLookup } from "@/lib/event-pass-ops";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmailVerification } from "@/components/email-verification";

type Mode = "create" | "password" | "otp";

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} className="mt-1" required {...props} />
    </div>
  );
}

export default function ClaimClient({ initial }: { initial: StudentPassLookup }) {
  const router = useRouter();
  const [info, setInfo] = useState(initial);
  const [mode, setMode] = useState<Mode>("create");
  const [proof, setProof] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ageOk, setAgeOk] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function post(url: string, body: unknown) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
    return data;
  }

  async function refresh() {
    const res = await fetch(`/api/student-pass?code=${encodeURIComponent(info.code)}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not load this pass.");
    if (data.existingPassPath) {
      router.replace(data.existingPassPath);
      return;
    }
    setPassword("");
    setInfo(data);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setOtpSent(false);
    setOtp("");
  }

  const authenticate = () =>
    run(async () => {
      const auth = createClient().auth;
      const address = email.trim().toLowerCase();
      if (mode === "otp") {
        if (!otpSent) {
          const { error: e } = await auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
          if (e) throw e;
          setOtpSent(true);
          return;
        }
        const { error: e } = await auth.verifyOtp({ email: address, token: otp.trim(), type: "email" });
        if (e) throw e;
      } else {
        if (mode === "create") {
          if (password.length < 8) throw new Error(NEW_PASSWORD_REQUIREMENT_COPY);
          if (!ageOk) throw new Error(PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR);
          await post("/api/public/payment-participant-signup", {
            joinCode: info.code,
            proof,
            email: address,
            password,
            fullName: `${firstName.trim()} ${lastName.trim()}`,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            confirmAge13OrOlder: true,
          }).catch((e: Error) => {
            if (/verified|Verify your email/i.test(e.message)) setProof(null);
            throw e;
          });
          setMode("password");
        }
        const { error: e } = await auth.signInWithPassword({ email: address, password });
        if (e) throw e;
      }
      await refresh();
    });

  const claim = () =>
    run(async () => {
      const data = await post("/api/student-pass", {
        code: info.code,
        ...(info.account?.name ? {} : { firstName, lastName }),
      });
      router.replace(data.passPath);
    });

  const nameFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id="first-name" label="First name" autoComplete="given-name" maxLength={60}
        value={firstName} onChange={(e) => setFirstName(e.target.value)} />
      <Field id="last-name" label="Last name" autoComplete="family-name" maxLength={60}
        value={lastName} onChange={(e) => setLastName(e.target.value)} />
    </div>
  );
  const submit = (label: string) => (
    <>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      <Button type="submit" disabled={busy} className="w-full bg-hh-primary text-white hover:bg-hh-primary/90">
        {busy ? "One moment…" : label}
      </Button>
    </>
  );
  const link = "text-sm text-hh-primary underline";
  const tabs = (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Account">
      <Button type="button" variant={mode === "create" ? "default" : "secondary"}
        aria-pressed={mode === "create"} onClick={() => switchMode("create")}>Create account</Button>
      <Button type="button" variant={mode !== "create" ? "default" : "secondary"}
        aria-pressed={mode !== "create"} onClick={() => switchMode("password")}>Sign in</Button>
    </div>
  );
  const switchAccount = (
    <button type="button" className={link} disabled={busy}
      onClick={() => void run(async () => { await createClient().auth.signOut({ scope: "local" }); setProof(null); switchMode("password"); await refresh(); })}>
      Use a different account
    </button>
  );

  return (
    <>
      <p className="inline-block rounded-md bg-violet-700 px-3 py-1 text-sm font-black tracking-widest text-white">
        {FREE_STUDENT_PASS_LABEL}
      </p>
      <div>
        <h1 className="text-2xl font-extrabold text-hh-dark">{info.campaignTitle}</h1>
        <p className="mt-1 text-slate-600">
          {[info.programName, info.organizationName].filter(Boolean).join(" · ")}
        </p>
      </div>

      {info.unavailable ? (
        <p className="rounded-lg border bg-white p-4 text-sm text-slate-700">{info.unavailable}</p>
      ) : (
        <p className="rounded-lg bg-violet-50 px-4 py-3 text-sm text-violet-950">
          This pass is free and covers one student. {STUDENT_ID_NOTE}
        </p>
      )}

      {info.account && !info.account.verified && !info.unavailable ? (
        <div className="space-y-4 rounded-xl border bg-white p-5">
          <EmailVerification bare kind="account" email={info.account.email}
            intro={`Before you claim your pass, confirm ${info.account.email} once with a code we email you.`}
            onVerified={() => setInfo({ ...info, account: { ...info.account!, verified: true } })} />
          {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
          {switchAccount}
        </div>
      ) : info.account ? (
        <form className="space-y-4 rounded-xl border bg-white p-5"
          onSubmit={(e) => { e.preventDefault(); void claim(); }}>
          <p className="text-sm text-slate-600">Signed in as {info.account.email}</p>
          {info.unavailable ? null : (
            <>
              {info.account.name ? (
                <div>
                  <p className="text-sm text-slate-600">Name on your pass</p>
                  <p className="text-xl font-bold text-hh-dark">{info.account.name}</p>
                </div>
              ) : (
                <>
                  <p className="text-sm text-slate-700">Add your first and last name to your account to continue.</p>
                  {nameFields}
                </>
              )}
              <p className="text-xs text-slate-500">
                The name on this pass must match your student ID and cannot be changed after you claim it.
              </p>
              {submit("Claim my Free Student Pass")}
            </>
          )}
          {switchAccount}
        </form>
      ) : mode === "create" && !proof ? (
        <div className="space-y-4 rounded-xl border bg-white p-5">
          {tabs}
          {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
          <EmailVerification bare kind="student" target={info.code} email={email}
            intro="Start with your email. We'll send you a code, then you'll create your account."
            onVerified={(address, p) => { setEmail(address); setProof(p); setError(null); }}
            onExistingAccount={(address) => { setEmail(address); switchMode("password"); setError(EXISTING_ACCOUNT_COPY); }} />
        </div>
      ) : (
        <form className="space-y-4 rounded-xl border bg-white p-5"
          onSubmit={(e) => { e.preventDefault(); void authenticate(); }}>
          {tabs}
          <p className="text-sm text-slate-600">
            {mode === "create"
              ? "Create your Heart & Hustle account with your first and last name. You will come right back here to claim your pass."
              : "Sign in with your Heart & Hustle account. You will come right back here to finish."}
          </p>
          {mode === "create" ? nameFields : null}
          <Field id="email" label="Email" type="email" autoComplete="email" readOnly={otpSent || mode === "create"}
            value={email} onChange={(e) => { setEmail(e.target.value); setProof(null); }} />
          {mode === "otp" ? (
            otpSent ? (
              <Field id="otp" label="Code from your email" inputMode="numeric" autoComplete="one-time-code"
                value={otp} onChange={(e) => setOtp(e.target.value)} />
            ) : null
          ) : (
            <div>
              <Field id="password" label="Password" type="password"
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
          {submit(mode === "create" ? "Create account" : mode === "otp" && !otpSent ? "Email me a code" : "Sign in")}
          {mode !== "create" ? (
            <div className="flex flex-wrap justify-between gap-2">
              <button type="button" className={link} onClick={() => switchMode(mode === "otp" ? "password" : "otp")}>
                {mode === "otp" ? "Use a password" : "Sign in with an email code"}
              </button>
              <Link href="/forgot-password" target="_blank" className={link}>Forgot password?</Link>
            </div>
          ) : null}
        </form>
      )}
    </>
  );
}
