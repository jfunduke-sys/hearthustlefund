import type { Metadata } from "next";
import Link from "next/link";
import {
  FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION,
  FundraisingServicesAgreementBody,
} from "@/lib/fundraising-services-agreement-document";
import {
  TermsAgreementNav,
  TermsPageShell,
} from "@/components/terms-page-shell";

const pfrReg =
  process.env.NEXT_PUBLIC_IL_PFR_REGISTRATION_NUMBER?.trim() || "[YOUR NUMBER]";

export const metadata: Metadata = {
  title: "Fundraiser Agreement",
  description:
    "Heart and Hustle Fundraising LLC Fundraising Services Agreement for Illinois fundraisers.",
  alternates: { canonical: "/terms/fundraiser" },
};

export default function FundraiserTermsPage() {
  return (
    <TermsPageShell title="Fundraiser Agreement">
      <TermsAgreementNav current="fundraiser" />
      <p className="mt-4 text-xs text-slate-500">
        Last updated: December 29, 2026. This page is the published{" "}
        <strong>Fundraising Services Agreement</strong> of Heart and Hustle
        Fundraising LLC (the &quot;Company&quot;). Document version{" "}
        <span className="font-mono">
          {FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION}
        </span>
        . Approved organizations also execute a signed copy with a W-9 for
        payouts. Organization and participant data practices are in our separate{" "}
        <Link href="/privacy" className="text-hh-primary underline">
          Privacy Policy
        </Link>
        .
      </p>

      <div className="mt-8 rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="text-center text-xl font-bold tracking-tight text-hh-dark sm:text-2xl">
          HEART AND HUSTLE FUNDRAISING LLC
        </h2>
        <p className="mt-2 text-center text-lg font-bold text-hh-dark">
          FUNDRAISING SERVICES AGREEMENT
        </p>
        <FundraisingServicesAgreementBody
          pfrReg={pfrReg}
          privacyPolicyHref="/privacy"
        />
      </div>
    </TermsPageShell>
  );
}
