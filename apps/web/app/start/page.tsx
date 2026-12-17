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
          What Do You Want to Set Up?
        </h1>
        <p className="mt-3 text-slate-600">
          Heart &amp; Hustle is the one-stop shop: payment collection nationwide
          and 100% return fundraising in Illinois. Most groups start by
          registering an Organization Account (Main Organizer). You can also
          request either product on its own — each keeps its own agreement.
        </p>
        <div className="mt-8 grid gap-4">
          <Link
            href="/register-organization"
            className="rounded-2xl border border-hh-primary/40 bg-white p-6 shadow-sm hover:border-hh-primary"
          >
            <p className="text-sm font-semibold text-hh-primary">Recommended</p>
            <h2 className="mt-1 text-xl font-bold text-hh-dark">
              Register My Organization
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Organization Account for schools, youth sports, park districts,
              booster clubs, and similar programs. Signs the Payment Collection
              Services Agreement at registration. After Heart &amp; Hustle
              approves, run payments and request fundraisers from your
              dashboard. Fundraiser agreements are signed separately when you
              request one.
            </p>
          </Link>
          <div className="grid gap-4 md:grid-cols-2">
            <Link
              href="/request-payments"
              className="rounded-2xl border bg-white p-6 shadow-sm hover:border-hh-primary"
            >
              <p className="text-sm font-semibold text-hh-primary">
                Payment Collection
              </p>
              <h2 className="mt-1 text-xl font-bold text-hh-dark">
                Collect Payments
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Individual request for invoices, dues, and payment campaigns —
                not donations.
              </p>
            </Link>
            <Link
              href="/request-fundraiser"
              className="rounded-2xl border bg-white p-6 shadow-sm hover:border-hh-primary"
            >
              <p className="text-sm font-semibold text-hh-primary">Fundraising</p>
              <h2 className="mt-1 text-xl font-bold text-hh-dark">
                Request a Fundraiser
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Charitable donation campaign. Includes its own fundraising
                agreement and HH code after approval.
              </p>
            </Link>
          </div>
        </div>
        <p className="mt-8 text-sm text-slate-500">
          Already approved?{" "}
          <Link href="/coach/login" className="text-hh-primary underline">
            Organizer Login
          </Link>
          {" · "}
          <Link href="/org/activate" className="text-hh-primary underline">
            Activate a Payment-Collection Code
          </Link>
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
