import type { Metadata } from "next";
import {
  PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION,
  PaymentCollectionAgreementBody,
} from "@/lib/payment-collection-agreement-document";
import {
  TermsAgreementNav,
  TermsPageShell,
} from "@/components/terms-page-shell";

export const metadata: Metadata = {
  title: "Organization Agreement",
  description:
    "Heart and Hustle Fundraising LLC Organization Agreement for payments and events.",
  alternates: { canonical: "/terms/organization" },
};

export default function OrganizationTermsPage() {
  return (
    <TermsPageShell title="Organization Agreement">
      <TermsAgreementNav current="organization" />
      <p className="mt-4 text-xs text-slate-500">
        This is the published Organization Agreement for Organization Accounts,
        payment campaigns, and events. It is not a fundraising agreement.
        Document version{" "}
        <span className="font-mono">
          {PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION}
        </span>
        .
      </p>

      <div className="mt-8 rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6">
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
    </TermsPageShell>
  );
}
