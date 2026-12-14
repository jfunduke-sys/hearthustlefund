import { BRAND } from "@/lib/brand";
import { SALES_TAX_ORG_RESPONSIBILITY } from "@heart-and-hustle/shared";

/** Bump when the document body text changes. */
export const PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION = "2" as const;

export function PaymentCollectionAgreementBody() {
  return (
    <section className="space-y-6 text-sm leading-relaxed text-slate-800 print:text-black">
      <p>
        This Payment Collection Services Agreement (&quot;Agreement&quot;) is
        entered into by and between Heart and Hustle Fundraising LLC
        (&quot;Company&quot;) and the undersigned organization
        (&quot;Organization&quot;).
      </p>
      <p>
        This Agreement covers <strong>invoices, dues, and payment requests</strong>{" "}
        only. It is <strong>not</strong> a charitable solicitation or fundraising
        campaign agreement. Donations, Illinois professional-fundraiser filing,
        and 100% donation language do not apply.
      </p>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">1. SERVICES</h3>
        <p className="mt-2">
          Company provides software and Stripe Checkout so Organization can
          request and collect payments from payers Organization designates.
          Funds are processed on Company&apos;s platform Stripe account.
          Organization may request disbursement of a payment campaign&apos;s
          available balance by <strong>check</strong> (typically 2–3 business
          days, no electronic transfer fee) or by{" "}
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
          (the fundraising tip) is <strong>not</strong> offered on this product.
          Bank-transfer (Connect) payouts also deduct a separate{" "}
          <strong>electronic transfer fee</strong> (0.25% + $0.25 of the payout
          amount) from the amount sent; check payouts do not include that fee.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">3. NOT DONATIONS</h3>
        <p className="mt-2">
          Amounts collected under this Agreement are program payments, not
          charitable contributions. Company does not issue donation receipts.
          Organization is responsible for how it describes charges to payers.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">4. SALES TAX</h3>
        <p className="mt-2">{SALES_TAX_ORG_RESPONSIBILITY}</p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">5. ACCESS</h3>
        <p className="mt-2">
          The person who activates the payment account is the account admin and
          may invite co-organizers (for example coaches) to create and manage
          payment requests. Organization is responsible for who it invites and
          for activity on the account.
        </p>
      </section>
      <section>
        <h3 className="text-base font-semibold text-hh-dark">6. RECORDS</h3>
        <p className="mt-2">
          Payment records are stored separately from fundraising donations.
          Company may delay payout pending fraud, chargebacks, or compliance
          review.
        </p>
      </section>
      <p className="text-xs text-slate-500">
        {BRAND.name} · Payment Collection Services Agreement v
        {PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION}
      </p>
    </section>
  );
}
