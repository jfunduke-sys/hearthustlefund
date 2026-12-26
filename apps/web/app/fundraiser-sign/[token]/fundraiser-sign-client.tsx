"use client";

import { useState, type FormEvent } from "react";
import { signAdminFundraiserInvite } from "@/app/actions/admin-fundraiser-sign";
import { FundraisingServicesAgreementBody } from "@/lib/fundraising-services-agreement-document";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";

const pfrReg =
  (process.env.NEXT_PUBLIC_IL_PFR_REGISTRATION_NUMBER ?? "").trim() ||
  "[YOUR NUMBER]";

export default function FundraiserSignClient({
  token,
  status,
  schoolName,
  activity,
  startDate,
  endDate,
  estimatedGoal,
  organizerName,
  organizerEmail,
}: {
  token: string;
  status: string;
  schoolName: string;
  activity: string;
  startDate: string;
  endDate: string;
  estimatedGoal: number;
  organizerName: string;
  organizerEmail: string;
}) {
  const [signerName, setSignerName] = useState("");
  const [signerTitle, setSignerTitle] = useState("");
  const [esign, setEsign] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(status === "signed");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!esign) {
      setError("Check the box to confirm your electronic signature.");
      return;
    }
    setLoading(true);
    const res = await signAdminFundraiserInvite({
      token,
      signerName,
      signerTitle,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setDone(true);
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
        <div>
          <p className="text-sm font-medium text-hh-primary">Heart & Hustle</p>
          <h1 className="text-2xl font-semibold text-hh-dark">
            Sign the Fundraiser Agreement
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {schoolName} · {activity}. SuperAdmin started this fundraiser. The
            organizer must e-sign. SuperAdmin cannot sign for you.
          </p>
        </div>

        <section className="rounded-xl border bg-white p-5 text-sm text-slate-700">
          <p>
            Organizer: <strong>{organizerName}</strong> · {organizerEmail}
          </p>
          <p className="mt-1">
            Dates: {startDate} to {endDate}
          </p>
          <p className="mt-1">
            Estimated goal: ${estimatedGoal.toFixed(2)}
          </p>
        </section>

        <section className="max-h-80 overflow-y-auto rounded-xl border bg-white p-5">
          <FundraisingServicesAgreementBody
            pfrReg={pfrReg}
            privacyPolicyHref="/privacy"
            feeModel="keep_100"
          />
        </section>

        {done ? (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            Thank you. Your Fundraiser Agreement is signed. Heart & Hustle will
            review the request and email the HH setup code if it is approved.
          </p>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-white p-5">
            <div>
              <Label htmlFor="signer-title">Title / role</Label>
              <Input
                id="signer-title"
                className="mt-1"
                value={signerTitle}
                onChange={(e) => setSignerTitle(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="signer-name">Typed legal name (signature)</Label>
              <Input
                id="signer-name"
                className="mt-1"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                required
              />
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <Checkbox
                checked={esign}
                onCheckedChange={(v) => setEsign(v === true)}
                className="mt-0.5"
              />
              <span>
                By typing my full legal name and checking this box, I agree this
                is my electronic signature on the Fundraiser Agreement.
              </span>
            </label>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <Button type="submit" disabled={loading}>
              {loading ? "Signing…" : "Sign Fundraiser Agreement"}
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
