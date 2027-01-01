"use client";

import { useState } from "react";
import Link from "next/link";
import { EXISTING_ACCOUNT_COPY, joinPersonName, parsePersonName, personNameFromParts, saveTicketPath } from "@heart-and-hustle/shared";
import { EmailApiError, EmailVerification, emailApi } from "@/components/email-verification";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MyApiError, myApi } from "@/lib/my-app-client";
import { createClient } from "@/lib/supabase/client";
import { rememberSaveProof } from "@/components/save-ticket-card";
import MyAuthForm from "@/app/my/auth-form";

export type JoinAccount = { email: string; name: string };
type Issued = { token: string; alreadyJoined: boolean; saveProof: string };

const card = "space-y-4 rounded-xl border bg-white p-5";
const primary = "w-full bg-hh-primary text-white hover:bg-hh-primary/90";
const link = "text-sm text-hh-primary underline";

/** Free event that requires a verified email. */
export default function VerifiedJoin({ joinCode, account }: { joinCode: string; account: JoinAccount | null }) {
  const initialName = personNameFromParts({ fullName: account?.name ?? "" });
  const [firstName, setFirstName] = useState(initialName.firstName);
  const [lastName, setLastName] = useState(initialName.lastName);
  const name = joinPersonName(firstName, lastName);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [proof, setProof] = useState<string | null>(null);
  const [step, setStep] = useState<"details" | "verify" | "signin">("details");
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if ((e instanceof MyApiError || e instanceof EmailApiError) && e.needsVerification) {
        setProof(null);
        setStep("verify");
      } else {
        setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const joinAsAccount = () =>
    run(async () => {
      const r = await myApi<{ token: string }>("/api/mobile/payment-campaign-join", "POST", {
        joinCode,
        fullName: name.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim() || null,
      });
      window.location.assign(`/pay/${encodeURIComponent(r.token)}/share`);
    });

  const joinAsGuest = (address: string, p: string) =>
    run(async () => {
      const r = await emailApi<Issued>({ action: "join", joinCode, email: address, proof: p, name: name.trim(), firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim() || null });
      rememberSaveProof(r.token, r.saveProof);
      setIssued(r);
    });

  const back = () => { setStep("details"); setError(null); };

  if (issued) {
    return (
      <div className={card} role="status">
        <h2 className="text-lg font-bold text-hh-dark">{issued.alreadyJoined ? "You already have a ticket" : "Your ticket is ready"}</h2>
        <p className="text-sm text-slate-600">
          {issued.alreadyJoined
            ? "This event allows one ticket per email, so here is the one you got earlier."
            : `We also emailed a copy to ${email}.`}{" "}
          Create an account to keep this ticket and find it again later.
        </p>
        <Button asChild className={primary}>
          <Link href={`${saveTicketPath(issued.token)}?v=${encodeURIComponent(issued.saveProof)}`}>Create an account</Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href={`/pay/${encodeURIComponent(issued.token)}/share`}>Show my ticket</Link>
        </Button>
      </div>
    );
  }

  if (step === "signin") {
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-800" role="status">{EXISTING_ACCOUNT_COPY}</p>
        <MyAuthForm initialEmail={email} next={`/pay/join/${encodeURIComponent(joinCode)}`} />
        <button type="button" className={link} onClick={back}>Use a different email</button>
      </div>
    );
  }

  if (step === "verify") {
    return account ? (
      <EmailVerification kind="account" email={account.email} onCancel={back}
        onVerified={() => { setStep("details"); void joinAsAccount(); }} />
    ) : (
      <EmailVerification kind="event" target={joinCode} email={email} onCancel={back}
        intro="This event asks for a verified email. We'll send you a code. One ticket per email."
        onVerified={(address, p) => { setEmail(address); setProof(p); setStep("details"); void joinAsGuest(address, p); }}
        onExistingAccount={(address) => { setEmail(address); setStep("signin"); }} />
    );
  }

  return (
    <form className={card} onSubmit={(e) => {
      e.preventDefault();
      setError(null);
      const digits = phone.replace(/\D/g, "");
      const parsedName = parsePersonName({ firstName, lastName }, "guest");
      if (!parsedName.ok) return setError(parsedName.error);
      if (phone.trim() && digits.length < 10) return setError("Enter a valid 10-digit U.S. phone, or leave it blank.");
      if (account) void joinAsAccount();
      else if (proof) void joinAsGuest(email, proof);
      else setStep("verify");
    }}>
      {account ? (
        <p className="text-sm text-slate-700">Signed in as <strong>{account.email}</strong></p>
      ) : (
        <p className="text-sm text-slate-600">Enter your first and last name, then confirm your email to get a free ticket. One ticket per email.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="firstName">First name</Label>
          <Input id="firstName" className="mt-1" required maxLength={60} autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="lastName">Last name</Label>
          <Input id="lastName" className="mt-1" required maxLength={60} autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
      </div>
      {proof ? <p className="text-sm text-emerald-700">{email} is verified.</p> : null}
      <div>
        <Label htmlFor="phone">Mobile phone (optional)</Label>
        <Input id="phone" type="tel" className="mt-1" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      <Button type="submit" className={primary} disabled={busy}>
        {busy ? "One moment…" : account || proof ? "Get Free Ticket" : "Continue"}
      </Button>
      {account ? (
        <button type="button" className={link} disabled={busy} onClick={() => void run(async () => {
          await createClient().auth.signOut({ scope: "local" });
          window.location.reload();
        })}>Use a different account</button>
      ) : null}
    </form>
  );
}
