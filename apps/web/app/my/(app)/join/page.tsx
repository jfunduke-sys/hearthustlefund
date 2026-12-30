"use client";

import { TicketPriceOptions } from "@/components/ticket-price-options";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseWebJoinInput, saveTicketPath, studentPassClaimPath } from "@heart-and-hustle/shared";
import { AppStoreLinks } from "@/components/app-store-links";
import { Button } from "@/components/ui/button";
import { EmailVerification } from "@/components/email-verification";
import { MyApiError, myApi } from "@/lib/my-app-client";
import { Field } from "../../auth-form";
import { PageHeading, useMyData } from "../shell";

type Campaign = {
  campaignTitle: string;
  organizationName: string;
  programName: string;
  joinCode: string;
  amountDue: number;
  kind: string;
  doublePrice?: number;
};

async function lookup<T>(path: string): Promise<{ data: T | null; error: string | null }> {
  const res = await fetch(path, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  return res.ok ? { data: body as T, error: null } : { data: null, error: body.error ?? null };
}

export default function MyJoinPage() {
  const router = useRouter();
  const { profile, reload } = useMyData();
  const [input, setInput] = useState("");
  const [name, setName] = useState([profile?.firstName, profile?.lastName].filter(Boolean).join(" "));
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [fundraiser, setFundraiser] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (e instanceof MyApiError && e.needsVerification) return setVerifying(true);
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const find = () =>
    run(async () => {
      setCampaign(null);
      setVerifying(false);
      setFundraiser(null);
      const target = parseWebJoinInput(input);
      if (!target) throw new Error("Enter a valid code or paste the link you were given.");
      if (target.kind === "student") return router.push(studentPassClaimPath(target.code));
      if (target.kind === "ticket") return router.push(saveTicketPath(target.token));

      let problem: string | null = null;
      if (target.kind === "code") {
        const found = await lookup<Campaign>(`/api/public/payment-campaign/${encodeURIComponent(target.code)}`);
        if (found.data) return setCampaign(found.data);
        problem = found.error;
        if (target.preferPayment) throw new Error(problem ?? "We couldn't find that code.");
      }
      const seg = target.kind === "code" ? target.code : target.slug;
      const fr = await lookup<{ team_name: string; school_name: string }>(`/api/public/fundraiser/${encodeURIComponent(seg)}`);
      if (fr.data) return setFundraiser(`${fr.data.team_name} · ${fr.data.school_name}`);
      throw new Error(problem ?? "We couldn't find that code.");
    });

  const join = () =>
    run(async () => {
      if (!campaign) return;
      const res = await myApi<{ token: string; alreadyJoined: boolean }>("/api/mobile/payment-campaign-join", "POST", {
        joinCode: campaign.joinCode,
        fullName: name.trim(),
      });
      await reload();
      const event = campaign.kind === "event";
      if (event && campaign.amountDue > 0 && !res.alreadyJoined) {
        router.push(`/pay/${encodeURIComponent(res.token)}`);
      } else {
        router.push(event ? "/my/events" : "/my/payments");
      }
    });

  return (
    <>
      <PageHeading title="Enter Code" lede="Type the code from your organizer or paste their link." />
      <form className="space-y-4 rounded-2xl border bg-white p-5" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <Field id="join-code" label="Code or link" required autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
        <Button type="submit" disabled={busy}>Continue</Button>
      </form>
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}

      {campaign && verifying ? (
        <EmailVerification kind="account" email={profile?.email ?? ""} onCancel={() => setVerifying(false)}
          onVerified={() => { setVerifying(false); void join(); }} />
      ) : campaign ? (
        <form className="space-y-4 rounded-2xl border bg-white p-5" onSubmit={(e) => { e.preventDefault(); void join(); }}>
          <div>
            <h2 className="text-lg font-extrabold text-hh-dark">{campaign.campaignTitle}</h2>
            <p className="text-sm text-slate-600">{[campaign.programName, campaign.organizationName].filter(Boolean).join(" · ")}</p>
            {campaign.doublePrice ? null : (
              <p className="mt-2 font-semibold tabular-nums text-hh-dark">
                {campaign.amountDue === 0 ? "Free" : `$${campaign.amountDue.toFixed(2)}`}
              </p>
            )}
          </div>
          {campaign.doublePrice ? <TicketPriceOptions single={campaign.amountDue} double={campaign.doublePrice} /> : null}
          <Field id="join-name" label="Participant name" required minLength={2} maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" disabled={busy}>
            {campaign.kind === "event" ? (campaign.amountDue > 0 ? "Continue to Payment" : "Get Free Ticket") : "Join"}
          </Button>
        </form>
      ) : null}

      {fundraiser ? (
        <AppStoreLinks title={fundraiser} description="Fundraisers are joined in the Heart & Hustle app. Sign in there with this account and enter the same code." />
      ) : null}
    </>
  );
}
