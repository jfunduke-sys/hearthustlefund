import type { Metadata } from "next";
import Link from "next/link";
import { MarketingSiteHeader } from "@/components/marketing-site-header";
import { MarketingFooter } from "@/components/marketing-footer";
import { MarketingPhoto } from "@/components/marketing-photo";
import { BRAND } from "@/lib/brand";
import { marketingSocial, MARKETING_SITE_DESCRIPTION } from "@/lib/marketing-seo";

const homeTitle = `Payments & Fundraising for Organizations | ${BRAND.name}`;
const homeDescription = MARKETING_SITE_DESCRIPTION;

export const metadata: Metadata = {
  title: { absolute: homeTitle },
  description: homeDescription,
  alternates: { canonical: "/" },
  ...marketingSocial(homeTitle, homeDescription, "/"),
};

export default function HomePage() {
  return (
    <div className="hh-paper min-h-screen overflow-x-hidden">
      <main>
        <section className="relative min-h-[100svh] overflow-hidden">
          <MarketingSiteHeader overlay />
          <MarketingPhoto
            src="/marketing/hero-night.jpg"
            alt="High school sports field under stadium lights at night"
            className="absolute inset-0"
            imageClassName="object-[center_35%] saturate-[.5] brightness-[.5] contrast-[1.05] sm:object-center"
            priority
          />
          <div
            className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/25 to-black/75"
            aria-hidden
          />
          <div className="hh-grain absolute inset-0" aria-hidden />
          <div className="relative z-[2] mx-auto flex min-h-[100svh] max-w-[90rem] flex-col justify-end px-4 pb-10 pt-28 sm:px-8 sm:pb-14 lg:px-10 lg:pb-20 lg:pt-36">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/80 sm:text-xs">
              Heart &amp; Hustle
            </p>
            <h1 className="mt-4 max-w-4xl font-display text-[2.35rem] font-medium leading-[1.05] tracking-tight text-white sm:text-6xl lg:text-7xl">
              Built by Heart. Powered by Hustle.
            </h1>
            <div className="mt-6 max-w-2xl border-l-[3px] border-white/45 pl-5 sm:mt-8 sm:pl-6">
              <p className="font-display text-[1.65rem] font-medium leading-[1.12] text-white sm:text-3xl lg:text-[2.15rem]">
                Payments and fundraising. One platform.
              </p>
              <p
                className="mt-4 text-base font-semibold leading-snug tracking-[0.03em] text-white drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)] sm:text-lg"
                aria-label="Compliance and privacy"
              >
                Designed to be FERPA and COPPA compliant
                <span className="mx-2.5 text-white/70" aria-hidden>
                  ·
                </span>
                We never sell data
              </p>
            </div>
            <h2 className="mt-7 max-w-xl text-lg font-medium leading-snug text-white sm:mt-8 sm:text-2xl">
              The one-stop shop for schools, youth sports, and community
              organizations that need a payment system that works — plus
              fundraising when you need it.
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-white/80 sm:text-base">
              Collect dues, fees, and invoices nationwide. Run 100% return
              fundraisers in Illinois. Separate products, one organizer
              dashboard.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3 sm:mt-10">
              <Link
                href="/register-organization"
                className="inline-flex items-center bg-hh-primary px-5 py-2.5 text-[13px] font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
              >
                Register My Organization
              </Link>
              <Link
                href="/request-payments"
                className="inline-flex items-center border border-white/55 bg-transparent px-5 py-2.5 text-[13px] font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
              >
                Collect Payments
              </Link>
              <Link
                href="/request-fundraiser"
                className="inline-flex items-center border border-white/55 bg-transparent px-5 py-2.5 text-[13px] font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
              >
                Request Fundraiser
              </Link>
            </div>
          </div>
        </section>

        <section className="grid lg:grid-cols-12">
          <div className="flex flex-col justify-center px-4 py-14 sm:px-8 sm:py-20 lg:col-span-5 lg:px-10 lg:py-24">
            <ul className="max-w-md space-y-8 text-base leading-relaxed text-neutral-700 sm:text-lg">
              <li>
                <strong className="font-semibold text-hh-dark">
                  Payment Collection Nationwide
                </strong>{" "}
                — dues, fees, invoices, and participant payment links. Clear
                campaigns, personal share links, and payouts to your
                organization.
              </li>
              <li>
                <strong className="font-semibold text-hh-dark">
                  100% Return Fundraising (Illinois)
                </strong>{" "}
                — stated donations go to your program. Payment processing is
                separate at checkout, not taken from the gift.
              </li>
              <li>
                <strong className="font-semibold text-hh-dark">
                  Built for Organizations
                </strong>{" "}
                — athletics, activities, booster clubs, park districts, and
                youth programs — with one Main Organizer account.
              </li>
              <li>
                <strong className="font-semibold text-hh-dark">
                  Zero Data Selling
                </strong>{" "}
                — student, payer, donor, and participant information stays in
                your campaigns.
              </li>
              <li>
                <strong className="font-semibold text-hh-dark">
                  Locally Built, Community Driven.
                </strong>
              </li>
            </ul>
          </div>
          <MarketingPhoto
            src="/marketing/gym.jpg"
            alt="Empty running track"
            className="min-h-[16rem] sm:min-h-[22rem] lg:col-span-7 lg:min-h-[36rem]"
            imageClassName="object-center"
            mono
            sizes="(min-width: 1024px) 58vw, 100vw"
          />
        </section>

        <section className="relative">
          <MarketingPhoto
            src="/marketing/football-field.jpg"
            alt="Empty soccer field at dusk"
            className="h-40 sm:h-56 lg:h-[22rem]"
            imageClassName="object-[center_40%] saturate-[.85]"
            sizes="100vw"
          />
          <div className="hh-grain absolute inset-0" aria-hidden />
        </section>

        <section className="mx-auto max-w-3xl px-4 py-16 sm:px-8 sm:py-24 lg:px-10">
          <h2 className="font-display text-3xl font-medium tracking-tight text-hh-dark sm:text-5xl">
            Why Organizations Choose {BRAND.name}
          </h2>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-neutral-700 sm:text-lg">
            Most tools force you to stitch together a payment processor, a
            fundraiser site, and spreadsheets. We don&apos;t. Register once,
            then run{" "}
            <strong className="font-semibold text-hh-dark">
              payment collection
            </strong>{" "}
            for programs that need dues and fees, and{" "}
            <strong className="font-semibold text-hh-dark">
              100% return fundraising
            </strong>{" "}
            for Illinois campaigns — with separate agreements so each product
            stays clear for your board and parents.
          </p>
        </section>

        <section className="grid items-stretch lg:grid-cols-12">
          <MarketingPhoto
            src="/marketing/baseball.jpg"
            alt="Football field with goalposts and bleachers"
            className="min-h-[18rem] sm:min-h-[24rem] lg:col-span-7 lg:min-h-[32rem]"
            imageClassName="object-[center_60%]"
            sizes="(min-width: 1024px) 60vw, 100vw"
          />
          <div className="flex flex-col justify-center gap-12 px-4 py-12 sm:px-8 lg:col-span-5 lg:px-12 lg:py-16">
            <div className="max-w-sm">
              <p className="font-display text-2xl font-medium text-hh-dark">
                Payment System That Fits
              </p>
              <p className="mt-3 text-sm leading-relaxed text-neutral-700 sm:text-base">
                Campaigns for teams and programs, participant join codes,
                personal pay links with QR, and bank or check payouts — without
                treating dues like donations.
              </p>
            </div>
            <div className="max-w-sm">
              <p className="font-display text-2xl font-medium text-hh-dark">
                Fundraising Without the Catalog
              </p>
              <p className="mt-3 text-sm leading-relaxed text-neutral-700 sm:text-base">
                Personal donation links and optional texting replace order forms
                and quota pressure — so Organizers focus on participants, not
                product sales.
              </p>
            </div>
          </div>
        </section>

        <section className="grid lg:grid-cols-12">
          <div className="order-2 flex flex-col justify-center gap-12 px-4 py-12 sm:px-8 lg:order-1 lg:col-span-5 lg:px-12 lg:py-16">
            <div className="max-w-sm">
              <p className="font-display text-2xl font-medium text-hh-dark">
                Quick Payouts
              </p>
              <p className="mt-3 text-sm leading-relaxed text-neutral-700 sm:text-base">
                After funds clear through Stripe, you can request payout to your
                organization&apos;s bank or by check — for payment campaigns and
                fundraisers alike.
              </p>
            </div>
            <div className="max-w-sm">
              <p className="font-display text-2xl font-medium text-hh-dark">
                Privacy You Can Stand Behind
              </p>
              <p className="mt-3 text-sm leading-relaxed text-neutral-700 sm:text-base">
                Designed to be FERPA and COPPA compliant. We don&apos;t sell
                student, payer, donor, or participant data.
              </p>
            </div>
          </div>
          <MarketingPhoto
            src="/marketing/stadium-bleachers.jpg"
            alt="Community athletic field and bleachers at dusk"
            className="order-1 min-h-[16rem] sm:min-h-[22rem] lg:order-2 lg:col-span-7 lg:min-h-[34rem]"
            imageClassName="object-[center_35%]"
            mono
            sizes="(min-width: 1024px) 58vw, 100vw"
          />
        </section>

        <section className="relative min-h-[22rem] overflow-hidden sm:min-h-[28rem] lg:min-h-[36rem]">
          <MarketingPhoto
            src="/marketing/sports-fields.jpg"
            alt="High school sports fields"
            className="absolute inset-0"
            imageClassName="object-cover object-center saturate-[.7] brightness-[.6]"
            sizes="100vw"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/25"
            aria-hidden
          />
          <div className="hh-grain absolute inset-0" aria-hidden />
          <div className="relative z-[2] flex min-h-[22rem] max-w-xl flex-col justify-end px-4 py-12 sm:min-h-[28rem] sm:px-8 lg:min-h-[36rem] lg:px-10 lg:py-16">
            <p className="mb-4 text-base leading-relaxed text-white/85 sm:text-lg">
              Ready for one account that handles payments and fundraising?
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/register-organization"
                className="inline-flex w-fit items-center bg-hh-primary px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
              >
                Register My Organization
              </Link>
              <Link
                href="/how-it-works"
                className="inline-flex w-fit items-center border border-white/55 bg-transparent px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
              >
                How It Works
              </Link>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
