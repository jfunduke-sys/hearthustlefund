import { BRAND } from "@/lib/brand";
import { SALES_TAX_ORG_RESPONSIBILITY } from "@heart-and-hustle/shared";

/** Bump when the document body text changes. */
export const PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION = "3" as const;

export function PaymentCollectionAgreementBody() {
  return (
    <section className="space-y-6 text-sm leading-relaxed text-slate-800 print:text-black">
      <p>
        This Organization Agreement (&quot;Agreement&quot;) is entered into by
        and between Heart and Hustle Fundraising LLC (&quot;Company&quot;) and
        the undersigned organization (&quot;Organization&quot;).
      </p>
      <p>
        This Agreement covers the Organization Account used for{" "}
        <strong>payment campaigns</strong> and <strong>events</strong>. It is{" "}
        <strong>not</strong> a charitable solicitation or fundraising campaign
        agreement. Donations, Illinois professional-fundraiser filing, and 100%
        donation language do not apply. Each fundraiser needs its own Fundraiser
        Agreement and organizer e-signature.
      </p>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">1. SERVICES</h3>
        <p className="mt-2">
          Company provides software and Stripe Checkout so Organization can
          collect program payments and event ticket payments from payers
          Organization designates. Payment campaigns collect dues, fees, trip
          payments, and similar amounts. Events sell tickets or admit guests,
          issue admit codes, and support door check-in. Funds are processed on
          Company&apos;s platform Stripe account. Organization may request
          disbursement of a payment campaign&apos;s or event&apos;s available
          balance by <strong>check</strong> (typically 2–3 business days, no
          electronic transfer fee) or by{" "}
          <strong>bank transfer via Stripe Connect</strong> (typically 1–2
          business days to Organization&apos;s bank, with an electronic transfer
          fee deducted from that payout).
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">2. FEES</h3>
        <p className="mt-2">
          Each payment is subject to an Electronic Payment Fee:{" "}
          <strong>3.9% + $0.30</strong> for cards and <strong>1%</strong> for
          U.S. bank (ACH) payments. Payers may cover that fee at checkout so
          Organization receives the stated amount, or Organization may receive
          the stated amount minus that fee. Optional Heart &amp; Hustle Support
          is <strong>not</strong> offered on payment campaigns or events.
          Bank-transfer (Connect) payouts also deduct a separate{" "}
          <strong>electronic transfer fee</strong> (0.25% + $0.25 of the payout
          amount) from the amount sent; check payouts do not include that fee.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">
          3. NOT DONATIONS
        </h3>
        <p className="mt-2">
          Amounts collected under this Agreement are program payments or event
          ticket payments, not charitable contributions. Company does not issue
          donation receipts. Organization is responsible for how it describes
          charges to payers.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">4. SALES TAX</h3>
        <p className="mt-2">{SALES_TAX_ORG_RESPONSIBILITY}</p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">
          5. PAYMENT CAMPAIGNS AND EVENTS
        </h3>
        <p className="mt-2">
          The account admin creates payment campaigns and events on the
          Organization Account. A payment campaign stays open or closed as the
          account admin sets it, subject to any optional start and end dates.
          An event requires an event date. Ticket sales start when Organization
          shares the event join code and stop when the event is closed. Each
          campaign or event pays out only its own current net balance. Closed
          and paid-out campaigns and events move to the organization&apos;s past
          records and remain available as a CSV download.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">6. ACCESS</h3>
        <p className="mt-2">
          The person who activates the Organization Account is the account
          admin and may invite co-organizers to help manage specific payment
          campaigns or events. Organization is responsible for who it invites
          and for activity on the account. Company SuperAdmin may assist an
          active organization by creating a payment campaign or event on that
          account, and by starting a fundraiser request. SuperAdmin cannot
          sign a Fundraiser Agreement for Organization. The organizer must
          e-sign each Fundraiser Agreement.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">7. RECORDS</h3>
        <p className="mt-2">
          Payment and event records are stored separately from fundraising
          donations. Company may delay payout pending fraud, chargebacks, or
          compliance review.
        </p>
      </section>
      <p className="text-xs text-slate-500">
        {BRAND.name} · Organization Agreement v
        {PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION}
      </p>
    </section>
  );
}
