import Link from "next/link";
import { MarketingSiteHeader } from "@/components/marketing-site-header";
import { MarketingFooter } from "@/components/marketing-footer";
import { BRAND } from "@/lib/brand";

export default function StartPage() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <MarketingSiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          {BRAND.name}
        </p>
        <h1 className="mt-2 text-3xl font-extrabold text-hh-dark">
          What do you want to set up?
        </h1>
        <p className="mt-3 text-slate-600">
          Fundraising and payment collection are separate products, with
          separate agreements. Pick one path. You can add the other later.
        </p>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <Link
            href="/request-fundraiser"
            className="rounded-2xl border bg-white p-6 shadow-sm hover:border-hh-primary"
          >
            <p className="text-sm font-semibold text-hh-primary">Fundraising</p>
            <h2 className="mt-1 text-xl font-bold text-hh-dark">
              Run a campaign
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Charitable donations, participant donate links, Illinois
              fundraising agreement, optional Heart &amp; Hustle Support.
            </p>
          </Link>
          <Link
            href="/request-payments"
            className="rounded-2xl border bg-white p-6 shadow-sm hover:border-hh-primary"
          >
            <p className="text-sm font-semibold text-hh-primary">
              Invoicing / payments
            </p>
            <h2 className="mt-1 text-xl font-bold text-hh-dark">
              Collect program payments
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Invoices, dues, and payment requests. Not donations. Account
              admin can invite coaches as co-organizers.
            </p>
          </Link>
        </div>
        <p className="mt-8 text-sm text-slate-500">
          Already approved?{" "}
          <Link href="/coach/login" className="text-hh-primary underline">
            Organizer login
          </Link>
          {" · "}
          <Link href="/org/activate" className="text-hh-primary underline">
            Activate a payment-collection code
          </Link>
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
