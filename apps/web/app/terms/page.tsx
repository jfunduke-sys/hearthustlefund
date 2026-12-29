import type { Metadata } from "next";
import Link from "next/link";
import { TermsPageShell } from "@/components/terms-page-shell";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Choose the Heart & Hustle Organization Agreement, Fundraiser Agreement, or view both.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <TermsPageShell title="Terms of Service">
      <p className="mt-4 text-sm leading-relaxed text-slate-600">
        Heart &amp; Hustle uses two program agreements. Choose one to view, or
        open both. Organization payments and events use the Organization
        Agreement. Illinois fundraising uses the Fundraiser Agreement.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link
          href="/terms/organization"
          className="flex flex-col border border-black/10 bg-white p-5 hover:border-hh-primary"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-hh-primary">
            Payments &amp; Events
          </p>
          <h2 className="mt-2 font-display text-2xl font-medium tracking-tight text-hh-dark">
            Organization Agreement
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
            Terms for Organization Accounts, payment campaigns, and ticketed
            events. Available nationwide.
          </p>
          <span className="mt-4 text-sm font-semibold text-hh-primary">
            View Organization Agreement →
          </span>
        </Link>

        <Link
          href="/terms/fundraiser"
          className="flex flex-col border border-black/10 bg-white p-5 hover:border-hh-primary"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-hh-primary">
            Illinois Fundraising
          </p>
          <h2 className="mt-2 font-display text-2xl font-medium tracking-tight text-hh-dark">
            Fundraiser Agreement
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
            Fundraising Services Agreement for 100% return campaigns. Each
            fundraiser still needs the organizer&apos;s e-signature.
          </p>
          <span className="mt-4 text-sm font-semibold text-hh-primary">
            View Fundraiser Agreement →
          </span>
        </Link>
      </div>

      <p className="mt-6">
        <Link
          href="/terms/both"
          className="inline-flex items-center bg-hh-primary px-5 py-2.5 text-sm font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
        >
          View both agreements
        </Link>
      </p>

      <p className="mt-8 text-xs leading-relaxed text-slate-500">
        Donor-facing policies are published at{" "}
        <Link href="/donor-privacy" className="text-hh-primary underline">
          Donor Privacy Policy
        </Link>{" "}
        and{" "}
        <Link href="/donor-terms" className="text-hh-primary underline">
          Donor terms
        </Link>
        . Participant SMS disclosures:{" "}
        <Link href="/sms-reminders" className="text-hh-primary underline">
          SMS Reminders
        </Link>
        .
      </p>
    </TermsPageShell>
  );
}
