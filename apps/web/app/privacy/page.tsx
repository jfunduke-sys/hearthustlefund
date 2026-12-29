import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { MarketingSiteHeader } from "@/components/marketing-site-header";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Organization and participant data practices for Heart & Hustle's website and mobile app.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="hh-paper min-h-screen">
      <MarketingSiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 text-slate-700">
      <Link href="/" className="text-sm text-hh-primary hover:underline">
        ← Home
      </Link>
      <h1 className="mt-6 font-display text-4xl font-medium tracking-tight text-hh-dark">Privacy Policy</h1>
      <p className="mt-2 text-sm text-slate-500">
        {BRAND.name} — operated by <strong>Heart and Hustle Fundraising LLC</strong>
        <span className="text-slate-400"> · </span>
        <Link href="/terms" className="text-hh-primary hover:underline">
          Terms of Service
        </Link>
      </p>
      <p className="mt-2 text-xs text-slate-500">
        This Privacy Policy applies to Company interactions with Organizations,
        Organizers, and participants on the website and mobile app. Donor-specific
        policies are published on donor-facing pages.
      </p>

      <p className="mt-6 rounded-lg border border-slate-200 bg-slate-50/90 px-4 py-3 text-sm leading-relaxed text-slate-800">
        <strong>Organizer</strong> means the coach, sponsor, or lead fundraising
        representative authorized by an Organization to manage campaigns. For this
        policy, participant activity is treated as part of Organization activity and
        responsibilities under our <Link href="/terms" className="text-hh-primary underline">Terms of Service</Link>.
      </p>

      <section className="mt-8 space-y-4 text-sm leading-relaxed">
        <h2 className="text-lg font-semibold text-hh-dark">What We Collect</h2>
        <p>
          We collect information Organizations and participants provide for campaign
          setup and operation: participant names, roster details, contact lists that
          users explicitly choose to upload, campaign metadata, account login data,
          and an optional participant profile photo.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">How We Use Data</h2>
        <p>
          We use personal data only to operate the platform, support campaign workflows,
          process payments through service providers, provide security and fraud controls,
          and satisfy legal, accounting, and compliance requirements.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">What We Do Not Do</h2>
        <p>
          We do <strong>not</strong> sell personal data. We do not use Organization or
          participant data for third-party advertising. We share data only with providers
          needed to run the service (for example hosting, auth, messaging, and payment
          processing) and only as required to perform those services or comply with law.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">Camera</h2>
        <p>
          The mobile app may request camera access so participants can scan an
          organizer&apos;s join QR code for a fundraiser, payment campaign, or
          event, and so they can take an optional profile photo. Camera frames
          used to read a join code stay on the device. We do not store photos or
          video from that scan. An optional profile photo is stored only if the
          participant chooses or takes one.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">Device Contacts</h2>
        <p>
          The mobile app may request access to contacts so participants can choose who to
          message for campaign outreach. Only contacts the user selects are sent to Company
          systems; we do not ingest the entire address book by default.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">SMS Reminders (A2P)</h2>
        <p>
          Heart and Hustle Fundraising LLC may send <strong>optional</strong> automated
          fundraiser reminder text messages only when a participant explicitly opts in
          inside the mobile app. Program details and consent language are published at{" "}
          <Link href="/sms-reminders" className="text-hh-primary underline">
            SMS Reminders
          </Link>
          .
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Message frequency:</strong> during an active campaign, about every
            three (3) days, plus one message on the final campaign day.
          </li>
          <li>
            <strong>Message and data rates may apply.</strong>
          </li>
          <li>
            <strong>Opt-out:</strong> reply <strong>STOP</strong> to cancel; reply{" "}
            <strong>HELP</strong> for help; or disable reminders in the app under Your
            Contact Info.
          </li>
          <li>
            <strong>Mobile number sharing:</strong> mobile phone numbers and opt-in data
            collected for this SMS program are <strong>not</strong> shared with third
            parties or affiliates for marketing or promotional purposes.
          </li>
        </ul>

        <h2 className="text-lg font-semibold text-hh-dark">Student and Youth Privacy</h2>
        <p>
          Heart &amp; Hustle is designed to be <strong>FERPA</strong> and{" "}
          <strong>COPPA</strong> compliant. We do not sell student or children&apos;s
          personal information. Organizations remain responsible for obtaining any
          required consents and following their own school, district, and program
          policies.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">Retention</h2>
        <p>
          We retain information under data-minimization principles and legal requirements.
          Contact/outreach data may be minimized after campaign closeout, while records
          needed for financial operations, dispute handling, tax/accounting, and compliance
          may be retained for required periods.
        </p>

        <h2 className="text-lg font-semibold text-hh-dark">Support and Requests</h2>
        <p>
          For privacy questions, contact <a className="text-hh-primary underline" href="mailto:privacy@hearthustlefund.com">privacy@hearthustlefund.com</a>. For general support, contact <a className="text-hh-primary underline" href="mailto:support@hearthustlefund.com">support@hearthustlefund.com</a>.
        </p>
      </section>
      </main>
    </div>
  );
}
