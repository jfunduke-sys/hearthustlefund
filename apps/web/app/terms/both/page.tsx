import type { Metadata } from "next";
import Link from "next/link";
import {
  FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION,
  FundraisingServicesAgreementBody,
} from "@/lib/fundraising-services-agreement-document";
import {
  PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION,
  PaymentCollectionAgreementBody,
} from "@/lib/payment-collection-agreement-document";
import {
  TermsAgreementNav,
  TermsPageShell,
} from "@/components/terms-page-shell";

const pfrReg =
  process.env.NEXT_PUBLIC_IL_PFR_REGISTRATION_NUMBER?.trim() || "[YOUR NUMBER]";

export const metadata: Metadata = {
  title: "Organization and Fundraiser Agreements",
  description:
    "Heart & Hustle Organization Agreement and Fundraiser Agreement, shown together.",
  alternates: { canonical: "/terms/both" },
};

export default function BothTermsPage() {
  return (
    <TermsPageShell title="Terms of Service">
      <TermsAgreementNav current="both" />
      <p className="mt-4 text-sm leading-relaxed text-slate-600">
        Both program agreements are shown below. Payments and events use the
        Organization Agreement. Illinois fundraising uses the Fundraiser
        Agreement.
      </p>

      <section id="organization-agreement" className="mt-10 scroll-mt-24">
        <p className="text-xs text-slate-500">
          Organization Agreement · Document version{" "}
          <span className="font-mono">
            {PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION}
          </span>
        </p>
        <div className="mt-4 rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-center text-xl font-bold tracking-tight text-hh-dark sm:text-2xl">
            HEART AND HUSTLE FUNDRAISING LLC
          </h2>
          <p className="mt-2 text-center text-lg font-bold text-hh-dark">
            ORGANIZATION AGREEMENT
          </p>
          <div className="mt-6">
            <PaymentCollectionAgreementBody />
          </div>
        </div>
      </section>

      <section id="fundraiser-agreement" className="mt-12 scroll-mt-24">
        <p className="text-xs text-slate-500">
          Fundraiser Agreement · Document version{" "}
          <span className="font-mono">
            {FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION}
          </span>
          . Privacy practices:{" "}
          <Link href="/privacy" className="text-hh-primary underline">
            Privacy Policy
          </Link>
          .
        </p>
        <div className="mt-4 rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6">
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
      </section>
    </TermsPageShell>
  );
}
