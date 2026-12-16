"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  acceptPaymentInvite,
  type PaymentInvitePreview,
} from "@/app/actions/payment-accounts";
import { NEW_PASSWORD_REQUIREMENT_COPY } from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type OkPreview = Extract<PaymentInvitePreview, { ok: true }>;

export default function JoinPaymentInviteClient({
  token,
  preview,
}: {
  token: string;
  preview: OkPreview;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [existingAccountMode, setExistingAccountMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const email = preview.email;
  const campaignLabel =
    preview.campaignTitle?.trim() ||
    preview.programName?.trim() ||
    "this payment campaign";
  const orgLabel = preview.organizationName?.trim() || "the organization";

  async function finishAccept() {
    const res = await acceptPaymentInvite({
      token,
      firstName,
      lastName,
    });
    const dest = res.campaignId
      ? `/org/payments/c/${encodeURIComponent(res.campaignId)}`
      : "/organizer";
    window.location.assign(dest);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!firstName.trim() || !lastName.trim()) {
      setError("Enter your first and last name.");
      return;
    }

    if (!existingAccountMode) {
      if (password.length < 8) {
        setError(NEW_PASSWORD_REQUIREMENT_COPY);
        return;
      }
      if (password !== passwordConfirm) {
        setError("Passwords do not match.");
        return;
      }
    } else if (password.length < 1) {
      setError("Enter your password.");
      return;
    }

    setLoading(true);
    const supabase = createClient();

    try {
      if (existingAccountMode) {
        const { error: signErr } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signErr) {
          setLoading(false);
          setError(signErr.message);
          return;
        }
        await finishAccept();
        return;
      }

      const { data, error: signUpErr } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            full_name: `${firstName.trim()} ${lastName.trim()}`,
          },
          emailRedirectTo: `${window.location.origin}/org/join/${encodeURIComponent(token)}`,
        },
      });

      if (signUpErr) {
        const msg = signUpErr.message.toLowerCase();
        if (
          msg.includes("already") ||
          msg.includes("registered") ||
          msg.includes("exists")
        ) {
          setExistingAccountMode(true);
          setPassword("");
          setPasswordConfirm("");
          setLoading(false);
          setError(
            "That email already has a password. Enter it below to join this campaign."
          );
          return;
        }
        setLoading(false);
        setError(signUpErr.message);
        return;
      }

      if (data.session) {
        await finishAccept();
        return;
      }

      // Some Supabase projects require email confirm before a session exists.
      const { error: signInAfter } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInAfter) {
        setLoading(false);
        setError(
          signInAfter.message ||
            "Account created. Check your email to confirm, then return here and sign in with your password."
        );
        setExistingAccountMode(true);
        setPassword("");
        setPasswordConfirm("");
        return;
      }
      await finishAccept();
    } catch (err) {
      setLoading(false);
      const raw =
        err instanceof Error ? err.message : "Could not join this campaign.";
      if (raw.includes("Server Components render") || raw.includes("digest")) {
        const dest = preview.campaignId
          ? `/org/payments/c/${encodeURIComponent(preview.campaignId)}`
          : "/organizer";
        window.location.assign(dest);
        return;
      }
      setError(raw);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md space-y-5 rounded-2xl border bg-white p-6 shadow-sm">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
            Co-Organizer Invite
          </p>
          <h1 className="mt-1 text-xl font-bold text-hh-dark">
            Join {campaignLabel}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Create your organizer login on this page (or sign in if you already
            have one), then you&apos;ll open{" "}
            <span className="font-medium text-slate-800">{campaignLabel}</span>{" "}
            for {orgLabel}.
          </p>
        </div>

        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              className="mt-1 bg-slate-50"
              type="email"
              value={email}
              readOnly
              autoComplete="username"
            />
            <p className="mt-1 text-xs text-slate-500">
              This is the address the invite was sent to — it&apos;s your
              username.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="first_name">First Name</Label>
              <Input
                id="first_name"
                className="mt-1"
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="last_name">Last Name</Label>
              <Input
                id="last_name"
                className="mt-1"
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="invite-password">
              {existingAccountMode ? "Password" : "Create Password"}
            </Label>
            <Input
              id="invite-password"
              className="mt-1"
              type="password"
              autoComplete={
                existingAccountMode ? "current-password" : "new-password"
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={existingAccountMode ? undefined : 8}
              required
            />
            {!existingAccountMode ? (
              <p className="mt-1 text-xs text-slate-500">
                {NEW_PASSWORD_REQUIREMENT_COPY}
              </p>
            ) : null}
          </div>

          {!existingAccountMode ? (
            <div>
              <Label htmlFor="invite-password2">Confirm Password</Label>
              <Input
                id="invite-password2"
                className="mt-1"
                type="password"
                autoComplete="new-password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                minLength={8}
                required
              />
            </div>
          ) : null}

          {error ? (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            className="w-full bg-hh-primary text-white"
            disabled={loading}
          >
            {loading
              ? "Working…"
              : existingAccountMode
                ? "Sign In & Join Campaign"
                : "Create Account & Join Campaign"}
          </Button>

          {existingAccountMode ? (
            <button
              type="button"
              className="w-full text-center text-sm text-slate-500 underline"
              onClick={() => {
                setExistingAccountMode(false);
                setPassword("");
                setPasswordConfirm("");
                setError(null);
              }}
            >
              Back to Create Password
            </button>
          ) : (
            <button
              type="button"
              className="w-full text-center text-sm text-slate-500 underline"
              onClick={() => {
                setExistingAccountMode(true);
                setPassword("");
                setPasswordConfirm("");
                setError(null);
              }}
            >
              Already have a password? Sign In Instead
            </button>
          )}
        </form>

        <p className="text-center text-xs text-slate-500">
          Payment collection only — not fundraising. You&apos;ll only see this
          campaign.{" "}
          <Link href="/" className="text-hh-primary underline">
            Home
          </Link>
        </p>
      </div>
    </div>
  );
}
