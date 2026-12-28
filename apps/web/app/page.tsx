import type { Metadata } from "next";
import Link from "next/link";
import { MarketingSiteHeader } from "@/components/marketing-site-header";
import { MarketingFooter } from "@/components/marketing-footer";
import { MarketingPhoto } from "@/components/marketing-photo";
import { LightShowPreview } from "@/components/light-show-preview";
import { PLATFORM } from "@heart-and-hustle/shared";
import {
  ANDROID_PLAY_STORE_URL,
  IOS_APP_STORE_URL,
} from "@/lib/mobile-store-urls";
import { marketingSocial, MARKETING_SITE_DESCRIPTION } from "@/lib/marketing-seo";

const homeTitle = `Heart & Hustle | Payments, Events & Fundraising`;
const homeDescription = MARKETING_SITE_DESCRIPTION;

export const metadata: Metadata = {
  title: { absolute: homeTitle },
  description: homeDescription,
  alternates: { canonical: "/" },
  ...marketingSocial(homeTitle, homeDescription, "/"),
};

const PRODUCTS = [
  {
    id: "payments",
    badge: "Nationwide",
    badgeTone: "nationwide" as const,
    title: "Organization Payments",
    summary:
      "Dues, fees, invoices, and participant join codes—without treating dues like donations.",
    bullets: [
      "Personal pay link & QR code for every participant",
      "Real-time organizer tracking of who paid",
      "Bank or check payouts after Stripe clearing",
    ],
    cta: "Collect Payments",
    href: "/request-payments",
  },
  {
    id: "events",
    badge: "Nationwide",
    badgeTone: "nationwide" as const,
    title: "Events & Ticketing",
    summary:
      "Schedule events, sell tickets online, and check guests in smoothly—with a built-in light show feature.",
    bullets: [
      "Online ticketing, attendee dropdown, and fast check-in",
      "Track ticket holders and payouts from one dashboard",
      "Built-in light show (Beat Flash & Heartbeat) from the ticket page",
    ],
    cta: "Host an Event",
    href: "/register-organization",
  },
  {
    id: "fundraising",
    badge: "Illinois Only",
    badgeTone: "illinois" as const,
    title: "100% Return Fundraising",
    summary:
      "Catalog-free fundraising where stated donations go to your organization. Processing is separate at checkout.",
    bullets: [
      "No wrapping paper, cookie dough, or quota pressure",
      "Personal donation links, QR codes, and optional texting",
      "Separate agreements so boards and parents stay clear",
    ],
    cta: "Request Fundraiser",
    href: "/request-fundraiser",
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#080C12] text-white">
      <main>
        {/* Hero */}
        <section className="relative min-h-[100svh] overflow-hidden">
          <MarketingSiteHeader overlay darkMenu />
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
            <h1 className="mt-4 max-w-4xl text-balance font-display text-[2.35rem] font-medium leading-[1.05] tracking-tight text-white sm:text-6xl lg:text-7xl">
              Built by Heart. Powered&nbsp;by&nbsp;Hustle.
            </h1>
            <div className="mt-6 max-w-2xl border-l-[3px] border-white/45 pl-5 sm:mt-8 sm:pl-6">
              <p className="text-balance font-display text-[1.65rem] font-medium leading-[1.12] text-white sm:text-3xl lg:text-[2.15rem]">
                Payments, events, and fundraising. One&nbsp;platform.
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
            <p className="mt-7 max-w-xl text-lg font-medium leading-snug text-white sm:mt-8 sm:text-2xl">
              Heart &amp; Hustle is the operations platform for schools, youth
              sports, and community organizations, bringing payments, events,
              ticketing, and fundraising together.
            </p>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-white/80 sm:text-base">
              Collect dues and host events nationwide. Run 100% return
              fundraisers in Illinois.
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
                href="#events"
                className="inline-flex items-center border border-white/55 bg-transparent px-5 py-2.5 text-[13px] font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
              >
                Host an Event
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

        {/* Three equal products */}
        <section className="border-b border-white/10 px-4 py-14 sm:px-8 sm:py-20 lg:px-10">
          <div className="mx-auto max-w-[90rem]">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F8A59B]">
                Powering your organization with Heart &amp; Hustle
              </p>
              <h2 className="mt-2 font-display text-3xl font-medium tracking-tight text-white sm:text-4xl">
                Organization operations, kept cleanly separate.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-white/80 sm:text-lg">
                Register once as a Main Organizer, then launch payment
                campaigns, ticketed events, or fundraisers—each with its own
                agreement so boards, treasurers, and parents stay clear.
              </p>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {PRODUCTS.map((product) => (
                <article
                  key={product.id}
                  id={product.id}
                  className="scroll-mt-24 flex flex-col gap-4 border border-white/15 bg-[#121826] p-6 sm:p-7"
                >
                  <div className="flex-1">
                    <span
                      className={
                        product.badgeTone === "illinois"
                          ? "inline-block rounded-full bg-[#FBEAE8] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-hh-primary"
                          : "inline-block rounded-full bg-[#E8EEF7] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-hh-dark"
                      }
                    >
                      {product.badge}
                    </span>
                    <h3 className="mt-3 font-display text-2xl font-medium tracking-tight text-white">
                      {product.title}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-white/80 sm:text-[15px]">
                      {product.summary}
                    </p>
                    <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-white/90">
                      {product.bullets.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <Link
                    href={product.href}
                    className="mt-auto inline-flex border-t border-white/10 pt-3 text-sm font-semibold text-[#F8A59B] hover:text-white hover:underline"
                  >
                    {product.cta} →
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Why Organizations Choose */}
        <section className="border-b border-white/10 bg-[#0C121C] px-4 py-16 text-center sm:px-8 sm:py-20 lg:px-10">
          <div className="mx-auto max-w-3xl">
            <h2 className="font-display text-3xl font-medium tracking-tight text-white sm:text-5xl">
              Why Organizations Choose Heart &amp; Hustle
            </h2>
            <p className="mt-6 text-base leading-relaxed text-white/80 sm:text-lg">
              Most organizations end up stitching together a payment processor,
              a ticketing site, a fundraiser platform, and messy spreadsheets.
              We put all three under one roof. Register once, then run{" "}
              <strong className="font-semibold text-white">
                organization payments
              </strong>{" "}
              and{" "}
              <strong className="font-semibold text-white">
                ticketed events
              </strong>{" "}
              nationwide—plus{" "}
              <strong className="font-semibold text-white">
                100% return fundraising
              </strong>{" "}
              in Illinois—with separate agreements so dues, tickets, and
              donations never get mixed up.
            </p>
            <p className="mt-8 flex flex-col items-center gap-2 text-sm font-semibold text-white sm:flex-row sm:flex-wrap sm:justify-center sm:gap-x-3 sm:gap-y-2">
              <span>Built for Schools, Athletics &amp; Boosters</span>
              <span className="hidden text-white/45 sm:inline" aria-hidden>
                ·
              </span>
              <span>Zero Data Selling</span>
              <span className="hidden text-white/45 sm:inline" aria-hidden>
                ·
              </span>
              <span>Locally Built, Community Driven</span>
            </p>
          </div>
        </section>

        {/* Feature deep-dives */}
        <section className="px-4 py-14 sm:px-8 sm:py-20 lg:px-10">
          <div className="mx-auto flex max-w-[90rem] flex-col gap-7">
            <div
              id="events-detail"
              className="scroll-mt-24 grid items-center gap-8 border border-white/10 bg-[#121826] px-6 py-10 text-white sm:px-8 lg:grid-cols-2 lg:gap-10 lg:px-10 lg:py-12"
            >
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F8A59B]">
                  Nationwide Events &amp; Ticketing
                </p>
                <h2 className="mt-2 font-display text-3xl font-medium tracking-tight sm:text-4xl">
                  Events &amp; Ticketing Made Simple
                </h2>
                <p className="mt-4 text-base leading-relaxed text-white/85">
                  Schedule events, sell and track tickets online, view your
                  ticket holders in one place, and check guests in fast—without
                  juggling spreadsheets or cash boxes.
                </p>
                <p className="mt-3 text-[15px] leading-relaxed text-white/80">
                  Events also include a built-in{" "}
                  <strong className="font-semibold text-white">light show</strong>{" "}
                  feature you can run from your laptop—attendees join straight
                  from their ticket page with{" "}
                  <strong className="font-semibold text-white">Beat Flash</strong>{" "}
                  or{" "}
                  <strong className="font-semibold text-white">Heartbeat</strong>{" "}
                  sequences.
                </p>
              </div>
              <LightShowPreview />
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="border border-white/15 bg-[#121826] p-6 sm:p-7">
                <h3 className="font-display text-2xl font-medium tracking-tight text-white">
                  Payment System That Fits
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-white/80">
                  Campaigns for teams and organizations, participant join codes,
                  personal pay links with QR codes, and bank or check
                  payouts—without treating dues like donations.
                </p>
              </div>

              <div className="border border-white/15 bg-[#121826] p-6 sm:p-7">
                <h3 className="font-display text-2xl font-medium tracking-tight text-white">
                  Fundraising Without the Catalog
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-white/80">
                  Personal donation links, QR codes, and optional texting
                  replace order forms and quota pressure—so organizers focus on
                  participants, not product sales. 100% return for Illinois
                  non-profits, with processing separate at checkout.
                </p>
              </div>

              <div className="border border-white/15 bg-[#121826] p-6 sm:p-7">
                <h3 className="font-display text-2xl font-medium tracking-tight text-white">
                  One App for Participants &amp; Fans
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-white/80">
                  Available on the App Store and Google Play so students,
                  parents, and fans can scan join QR codes and keep their
                  tickets, payment links, and fundraiser pages in one place.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <a
                    href={IOS_APP_STORE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center rounded-md bg-white px-3 py-2 text-sm font-semibold text-hh-dark hover:bg-white/90"
                  >
                    App Store
                  </a>
                  <a
                    href={ANDROID_PLAY_STORE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center rounded-md border border-white/40 bg-transparent px-3 py-2 text-sm font-semibold text-white hover:bg-white/10"
                  >
                    Google Play
                  </a>
                </div>
              </div>

              <div className="border border-white/15 bg-[#121826] p-6 sm:p-7">
                <h3 className="font-display text-2xl font-medium tracking-tight text-white">
                  Quick Payouts &amp; Privacy You Can Stand Behind
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-white/80">
                  After funds clear through Stripe, request payouts to your
                  organization&apos;s bank or by check across payments, events,
                  and fundraisers. Designed to be FERPA and COPPA compliant with
                  zero data selling—and the app uses the camera only to scan
                  join QR codes.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="border-t border-white/10 bg-[#080C12] px-4 py-16 text-center text-white sm:px-8 sm:py-20 lg:px-10">
          <div className="mx-auto max-w-2xl">
            <h2 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">
              Ready to run payments, events, and fundraising in one place?
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-white/80">
              Register your organization once and launch your first campaign,
              event, or fundraiser in minutes.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/register-organization"
                className="inline-flex items-center bg-hh-primary px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
              >
                Register My Organization
              </Link>
              <Link
                href="/coach/login"
                className="inline-flex items-center border border-white/55 bg-transparent px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
              >
                Organizer Login
              </Link>
            </div>
            <p className="mt-10 border-t border-white/10 pt-5 text-xs tracking-wide text-white/70">
              {PLATFORM.displayName} · Manteno, Illinois · FERPA &amp; COPPA
              Compliant · Zero Data Selling
            </p>
          </div>
        </section>
      </main>

      <MarketingFooter tone="dark" />
    </div>
  );
}
