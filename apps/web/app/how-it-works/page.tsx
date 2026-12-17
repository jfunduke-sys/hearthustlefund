import type { Metadata } from "next";
import Link from "next/link";
import { MarketingSiteHeader } from "@/components/marketing-site-header";
import { MarketingFooter } from "@/components/marketing-footer";
import { MarketingPhoto } from "@/components/marketing-photo";
import { BRAND } from "@/lib/brand";
import { HowToJsonLd } from "@/components/howto-json-ld";
import { marketingSocial } from "@/lib/marketing-seo";

const howItWorksTitle = "How Payments & Fundraising Work";
const howItWorksDescription =
  "Two clear paths on Heart & Hustle: payment collection nationwide for dues and fees, and 100% return fundraising in Illinois — from registration through payout.";

export const metadata: Metadata = {
  title: howItWorksTitle,
  description: howItWorksDescription,
  alternates: { canonical: "/how-it-works" },
  ...marketingSocial(howItWorksTitle, howItWorksDescription, "/how-it-works"),
};

type Step = {
  title: string;
  summary: string;
  detail: string;
};

const PAYMENT_STEPS: Step[] = [
  {
    title: "Register Your Organization",
    summary:
      "Create a Main Organizer account — or submit a payment-collection request — and sign the Payment Collection Services Agreement.",
    detail:
      "Heart & Hustle reviews every registration. After approval, we email a PP- setup code to the Main Organizer contact you listed. Fundraising is not signed here; it uses a separate agreement when you request a campaign.",
  },
  {
    title: "Activate & Open Payment Collection",
    summary:
      "Use Organizer Login → Start With My Code with your PP- code, create a password, then open Payment Collection.",
    detail:
      "Your Organization Account is ready for dues, fees, invoices, and participant payment campaigns — available nationwide. Connect payouts when you are ready to receive funds.",
  },
  {
    title: "Create Campaigns or Single Payment Links",
    summary:
      "Launch a payment campaign for a team or program, or create a standalone payment link for one payee.",
    detail:
      "Set amounts, dates, and whether the Electronic Payment Fee is added at checkout (standard) or deducted from the charge. Invite co-organizers for specific campaigns.",
  },
  {
    title: "Participants Join & Pay",
    summary:
      "Share a join code or personal pay link (with QR). Participants register once; each gets a unique checkout link.",
    detail:
      "Track who has paid from the campaign dashboard. Paid counts and personal links stay with the campaign — not mixed with fundraising donations.",
  },
  {
    title: "Payout to Your Organization",
    summary:
      "Request bank or check payout of cleared payment-campaign balances from your dashboard.",
    detail:
      "Payment collection payouts are separate from fundraising. Each campaign’s net balance is yours to request when funds have cleared.",
  },
];

const FUNDRAISING_STEPS: Step[] = [
  {
    title: "Request a Fundraiser",
    summary:
      "The Organizer submits an Illinois fundraiser request and signs the Fundraising Services Agreement.",
    detail:
      "Usually the Head Organizer or fundraising contact completes the form with school and district details. Their email is tied to the HH campaign setup code. School administration typically signs required Illinois paperwork when Heart & Hustle sends it.",
  },
  {
    title: "Compliance & Illinois Paperwork",
    summary:
      "We review every request and complete required Illinois steps before any campaign goes live.",
    detail:
      "Heart & Hustle follows Illinois-oriented compliance practices. Required paperwork is sent, collected, and verified. Requests remain pending until this step is satisfied.",
  },
  {
    title: "Approval & Campaign Setup Code",
    summary:
      "Approved programs receive a one-time HH campaign setup code tied to the Organizer’s email.",
    detail:
      "That code is only for creating the fundraising campaign on the website — not for participants joining in the app, and not for payment collection (which uses PP- codes).",
  },
  {
    title: "Organizer Activates & Builds the Campaign",
    summary:
      "Organizer Login → Start With My Code, then complete fundraiser details, goals, and dates.",
    detail:
      "When the campaign is active, the platform assigns a 7-character team join code for participants (plus an optional web link).",
  },
  {
    title: "Participants Join & Share",
    summary:
      "Participants join in the mobile app with the team code and get a personal donation link.",
    detail:
      "Contacts and reminder texting use the same participant model whether someone uses the mobile app or the web — one record per person per campaign.",
  },
  {
    title: "Donations, Close & Payout",
    summary:
      "Supporters donate through secure checkout; after the end date, Heart & Hustle prepares your program’s share for payout.",
    detail:
      "Subject to a W-9 and executed agreement on file, Company initiates disbursement within three business days after applicable funds have cleared through Stripe, as described in the Terms of Service.",
  },
];

function StepBlock({
  step,
  index,
}: {
  step: Step;
  index: number;
}) {
  return (
    <li className="grid gap-4 border-t border-black/10 py-10 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:gap-8 sm:py-14">
      <p className="font-display text-3xl font-medium tabular-nums text-hh-primary sm:text-4xl">
        {String(index + 1).padStart(2, "0")}
      </p>
      <div className="max-w-2xl">
        <h3 className="font-display text-2xl font-medium tracking-tight text-hh-dark sm:text-3xl">
          {step.title}
        </h3>
        <p className="mt-3 text-base font-medium leading-relaxed text-hh-dark">
          {step.summary}
        </p>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600 sm:text-[15px]">
          {step.detail}
        </p>
      </div>
    </li>
  );
}

export default function HowItWorksPage() {
  return (
    <div className="hh-paper min-h-screen">
      <HowToJsonLd
        paymentSteps={PAYMENT_STEPS}
        fundraisingSteps={FUNDRAISING_STEPS}
      />
      <section className="relative min-h-[22rem] overflow-hidden sm:min-h-[28rem] lg:min-h-[32rem]">
        <MarketingSiteHeader overlay />
        <MarketingPhoto
          src="/marketing/stadium-bleachers.jpg"
          alt="Community athletic field and bleachers at dusk"
          className="absolute inset-0"
          imageClassName="object-[center_30%] saturate-[.5] brightness-[.55]"
          priority
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/30 to-black/75"
          aria-hidden
        />
        <div className="hh-grain absolute inset-0" aria-hidden />
        <div className="relative z-[2] mx-auto flex min-h-[22rem] max-w-[90rem] flex-col justify-end px-4 pb-10 pt-28 sm:min-h-[28rem] sm:px-8 sm:pb-14 lg:min-h-[32rem] lg:px-10 lg:pt-36">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/75 sm:text-xs">
            Two products · One platform
          </p>
          <h1 className="mt-3 font-display text-4xl font-medium tracking-tight text-white sm:text-6xl">
            How It Works
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
            {BRAND.name} is built for organizations that need a payment system
            that works — and fundraising when the season calls for it. Choose
            your path below.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href="#payments"
              className="inline-flex items-center border border-white/55 bg-transparent px-4 py-2 text-[13px] font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
            >
              Payment Collection
            </a>
            <a
              href="#fundraising"
              className="inline-flex items-center border border-white/55 bg-transparent px-4 py-2 text-[13px] font-medium tracking-[0.04em] text-white hover:border-white hover:bg-white/10"
            >
              Fundraising (Illinois)
            </a>
          </div>
        </div>
      </section>

      <main>
        <section
          id="payments"
          className="scroll-mt-8 border-b border-black/10"
        >
          <div className="mx-auto max-w-4xl px-4 pt-14 sm:px-8 sm:pt-20 lg:px-10">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-hh-primary">
              Path 1 · Nationwide
            </p>
            <h2 className="mt-2 font-display text-3xl font-medium tracking-tight text-hh-dark sm:text-4xl">
              Payment Collection
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-neutral-700">
              Dues, fees, invoices, and participant payment links — not
              donations. Separate from fundraising, with its own agreement and
              PP- setup codes.
            </p>
          </div>
          <ol className="mx-auto max-w-4xl px-4 sm:px-8 lg:px-10">
            {PAYMENT_STEPS.map((step, i) => (
              <StepBlock key={step.title} step={step} index={i} />
            ))}
          </ol>
          <div className="mx-auto max-w-4xl px-4 pb-14 sm:px-8 sm:pb-16 lg:px-10">
            <Link
              href="/register-organization"
              className="inline-flex items-center bg-hh-primary px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
            >
              Register My Organization
            </Link>
            <Link
              href="/request-payments"
              className="ml-3 inline-flex items-center border border-hh-dark px-6 py-3 text-sm font-medium tracking-[0.04em] text-hh-dark hover:bg-hh-dark hover:text-white"
            >
              Collect Payments
            </Link>
          </div>
        </section>

        <div className="relative">
          <MarketingPhoto
            src="/marketing/gym.jpg"
            alt="Empty running track"
            className="h-44 sm:h-64 lg:h-80"
            mono
          />
          <div className="hh-grain absolute inset-0" aria-hidden />
        </div>

        <section id="fundraising" className="scroll-mt-8">
          <div className="mx-auto max-w-4xl px-4 pt-14 sm:px-8 sm:pt-20 lg:px-10">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-hh-primary">
              Path 2 · Illinois only
            </p>
            <h2 className="mt-2 font-display text-3xl font-medium tracking-tight text-hh-dark sm:text-4xl">
              100% Return Fundraising
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-neutral-700">
              Charitable donation campaigns for schools, youth sports, park
              districts, and similar Illinois programs. Stated gifts go to your
              program; processing is separate at checkout.
            </p>
          </div>
          <ol className="mx-auto max-w-4xl px-4 sm:px-8 lg:px-10">
            {FUNDRAISING_STEPS.slice(0, 3).map((step, i) => (
              <StepBlock key={step.title} step={step} index={i} />
            ))}
          </ol>

          <div className="relative my-4">
            <MarketingPhoto
              src="/marketing/baseball.jpg"
              alt="Football field with goalposts and bleachers"
              className="h-44 sm:h-64 lg:h-80"
              imageClassName="object-[center_70%]"
            />
            <div className="hh-grain absolute inset-0" aria-hidden />
          </div>

          <ol className="mx-auto max-w-4xl px-4 sm:px-8 lg:px-10" start={4}>
            {FUNDRAISING_STEPS.slice(3).map((step, i) => (
              <StepBlock key={step.title} step={step} index={i + 3} />
            ))}
          </ol>

          <div className="mx-auto max-w-4xl px-4 pb-14 sm:px-8 sm:pb-16 lg:px-10">
            <Link
              href="/request-fundraiser"
              className="inline-flex items-center bg-hh-primary px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
            >
              Request a Fundraiser
            </Link>
            <Link
              href="/coach/login"
              className="ml-3 inline-flex items-center border border-hh-dark px-6 py-3 text-sm font-medium tracking-[0.04em] text-hh-dark hover:bg-hh-dark hover:text-white"
            >
              Organizer Login
            </Link>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-4 py-16 sm:px-8 sm:py-24">
          <h2 className="font-display text-3xl font-medium tracking-tight text-hh-dark sm:text-4xl">
            One Account. Both Paths.
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-neutral-700">
            Most groups start by registering an Organization Account. From your
            organizer dashboard you can run payment collection anytime and
            request Illinois fundraisers when you need them — each with its own
            agreement and setup codes.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link
              href="/register-organization"
              className="inline-flex items-center bg-hh-primary px-6 py-3 text-sm font-medium tracking-[0.04em] text-white hover:bg-[#a33225]"
            >
              Register My Organization
            </Link>
            <Link
              href="/start"
              className="inline-flex items-center border border-hh-dark px-6 py-3 text-sm font-medium tracking-[0.04em] text-hh-dark hover:bg-hh-dark hover:text-white"
            >
              Compare Options
            </Link>
          </div>
        </section>
      </main>

      <MarketingFooter includeSms={false} />
    </div>
  );
}
