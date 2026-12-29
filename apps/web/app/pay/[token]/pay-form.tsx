"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { loadStripe } from "@stripe/stripe-js";
import { BRAND, MIN_DONATION_DOLLARS } from "@/lib/brand";
import {
  SALES_TAX_ORG_RESPONSIBILITY,
  TICKET_RECEIPT_EMAIL_LABEL,
  TICKET_RECEIPT_EMAIL_REQUIRED,
  normalizeTicketReceiptEmail,
  computeProgramPaymentCheckout,
  parseAttendingStudentName,
  parseGuestDetails,
  formatProgramBillStatus,
  programPaymentCardFeeDescription,
  type CheckoutPaymentMethod,
  type FeePaymentMode,
  type ProgramBillKind,
  type ProgramBillStatus,
} from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckoutQrBlock } from "@/components/checkout-qr";
import { AppStoreLinks } from "@/components/app-store-links";
import { normalizePhoneDigits } from "@/lib/phone";
import { EMPTY_GUEST, GuestDetailsFields } from "@/components/guest-details-fields";

const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null;

type Props = {
  bill: {
    id: string;
    token: string;
    kind: ProgramBillKind;
    status: ProgramBillStatus;
    title: string;
    description: string | null;
    payerName: string | null;
    payerEmail: string | null;
    dueDate: string | null;
    studentName: string | null;
  };
  schoolName: string;
  teamName: string;
  logoUrl?: string | null;
  /** Campaign setting: true = fee on top (default); false = deduct from amount. */
  payerCoversEpf?: boolean;
  /** Payment-account bills collect student name; fundraiser bills do not. */
  collectStudentName?: boolean;
  /** Prefill / lock student name when this is a participant pay link. */
  studentNamePrefill?: string | null;
  studentNameLocked?: boolean;
  lines: { description: string; quantity: number; unit_amount: number }[];
  stated: number;
  paid: number;
  pageUrl: string;
  admitCode?: string | null;
  admitHref?: string | null;
  lightShowHref?: string | null;
  isEventTicket?: boolean;
  parentPayHref?: string | null;
  /** Full price for a double ticket when the event offers one. */
  doublePrice?: number | null;
  /** Offer to save a paid ticket to an account. */
  accountPrompt?: React.ReactNode;
};

export default function PayForm({
  bill,
  schoolName,
  teamName,
  logoUrl,
  payerCoversEpf = true,
  collectStudentName = false,
  studentNamePrefill = null,
  studentNameLocked = false,
  lines,
  stated,
  paid,
  pageUrl,
  admitCode = null,
  admitHref = null,
  lightShowHref = null,
  isEventTicket = false,
  parentPayHref = null,
  doublePrice = null,
  accountPrompt = null,
}: Props) {
  const singleRemaining = Math.round((stated - paid) * 100) / 100;
  const closed =
    bill.status === "cancelled" ||
    bill.status === "paid" ||
    singleRemaining < MIN_DONATION_DOLLARS;
  const [ticketChoice, setTicketChoice] = useState<"single" | "double">("single");
  const [attendeeName, setAttendeeName] = useState(studentNamePrefill ?? bill.studentName ?? "");
  const [attendeeConfirmed, setAttendeeConfirmed] = useState(false);
  const [guest, setGuest] = useState(EMPTY_GUEST);
  const offersDouble = doublePrice != null && !closed;
  const isDouble = offersDouble && ticketChoice === "double";
  const remaining = isDouble ? doublePrice! : singleRemaining;
  const needsApprovalEmail = isDouble && guest.outsideSchool;

  const [payerName, setPayerName] = useState(bill.payerName ?? "");
  const [payerEmail, setPayerEmail] = useState(bill.payerEmail ?? "");
  const [payerPhone, setPayerPhone] = useState("");
  const [studentName, setStudentName] = useState(
    studentNamePrefill ?? bill.studentName ?? ""
  );
  const [paymentMethod, setPaymentMethod] =
    useState<CheckoutPaymentMethod>("card");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const feeMode: FeePaymentMode = payerCoversEpf
    ? "donor_covered"
    : "deducted_from_donation";
  const breakdown = useMemo(
    () =>
      computeProgramPaymentCheckout({
        statedAmount: Math.max(0, remaining),
        feeMode,
        paymentMethod,
      }),
    [remaining, feeMode, paymentMethod]
  );

  async function pay() {
    setError(null);
    if (closed) return;
    if (!payerName.trim()) {
      setError("Enter your name.");
      return;
    }
    if (
      collectStudentName &&
      studentNameLocked &&
      !studentName.trim()
    ) {
      setError("Participant name is required on this pay link.");
      return;
    }
    if (isDouble) {
      const attendee = parseAttendingStudentName(attendeeName);
      const parsedGuest = parseGuestDetails(guest);
      const problem = !attendee.ok
        ? attendee.error
        : !attendeeConfirmed
          ? "Confirm the name of the student who is attending."
          : !parsedGuest.ok
            ? parsedGuest.error
              : null;
      if (problem) {
        setError(problem);
        return;
      }
    }
    if (isEventTicket && !normalizeTicketReceiptEmail(payerEmail)) {
      setError(TICKET_RECEIPT_EMAIL_REQUIRED);
      document.getElementById("payerEmail")?.focus();
      return;
    }
    const digits = normalizePhoneDigits(payerPhone);
    if (payerPhone.trim() && digits.length < 10) {
      setError("Enter a valid 10-digit U.S. mobile number or leave phone blank.");
      return;
    }
    if (!stripePromise) {
      setError("Stripe is not configured.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/create-program-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: bill.id,
          token: bill.token,
          feePaymentMode: feeMode,
          paymentMethod, // fee mode is campaign-controlled; server enforces it
          payer_name: payerName.trim(),
          payer_email: payerEmail.trim() || null,
          payer_phone: digits.length >= 10 ? digits : null,
          student_name: collectStudentName ? studentName.trim() : null,
          ...(isDouble
            ? {
                doubleTicket: {
                  attendeeName: attendeeName.trim(),
                  attendeeConfirmed,
                  expectedPrice: doublePrice,
                  guest,
                },
              }
            : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Could not start checkout.");
        return;
      }
      const stripe = await stripePromise;
      if (!stripe) {
        setError("Stripe failed to load.");
        return;
      }
      const { error: stripeErr } = await stripe.redirectToCheckout({
        sessionId: body.sessionId,
      });
      if (stripeErr) setError(stripeErr.message ?? "Checkout failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-4">
          <Link href="/" className="text-sm text-hh-primary">
            ← {BRAND.name}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-5 px-4 py-8">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt=""
            className="mx-auto h-24 w-auto max-w-full object-contain"
          />
        ) : null}
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          {isEventTicket
            ? "Event ticket — payment required"
            : "Program payment — not a donation"}
        </p>
        <h1 className="text-2xl font-extrabold text-hh-dark">{bill.title}</h1>
        <p className="text-slate-600">
          {teamName} · {schoolName}
        </p>
        <p className="text-xs text-slate-500">Powered by {BRAND.name}</p>
        {bill.description ? (
          <p className="text-sm text-slate-600">{bill.description}</p>
        ) : null}
        <p className="text-xs capitalize text-slate-500">
          Status: {formatProgramBillStatus(bill.status)}
          {bill.dueDate ? ` · Due ${bill.dueDate}` : ""}
        </p>
        {isEventTicket && !closed ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            This ticket is not paid yet. Pay now to receive the one-time admit
            code for the door.
          </p>
        ) : null}

        {offersDouble ? (
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-2 text-sm font-semibold text-hh-dark">Choose your ticket</legend>
            {(
              [
                ["single", "Single", "1 person", singleRemaining],
                ["double", "Double", "2 people", doublePrice!],
              ] as const
            ).map(([value, label, people, price]) => (
              <label
                key={value}
                className={`cursor-pointer rounded-xl border-2 bg-white p-4 ${
                  ticketChoice === value ? "border-hh-primary" : "border-slate-200"
                }`}
              >
                <span className="flex items-center gap-2 font-semibold text-hh-dark">
                  <input
                    type="radio"
                    name="ticket-choice"
                    checked={ticketChoice === value}
                    onChange={() => {
                      setTicketChoice(value);
                      setError(null);
                    }}
                  />
                  {label}
                </span>
                <span className="mt-1 block text-xl font-bold tabular-nums text-hh-dark">
                  ${price.toFixed(2)}
                </span>
                <span className="block text-xs text-slate-500">{people}</span>
              </label>
            ))}
          </fieldset>
        ) : null}

        <ul className="divide-y rounded-xl border bg-white text-sm">
          {(isDouble
            ? [{ description: `${bill.title} · Double ticket`, quantity: 1, unit_amount: remaining }]
            : lines
          ).map((l, i) => (
            <li key={i} className="flex justify-between px-4 py-3">
              <span>
                {l.description}
                {Number(l.quantity) !== 1 ? ` × ${l.quantity}` : ""}
              </span>
              <span className="tabular-nums">
                ${(Number(l.quantity) * Number(l.unit_amount)).toFixed(2)}
              </span>
            </li>
          ))}
          <li className="flex justify-between px-4 py-3 font-semibold">
            <span>Amount due</span>
            <span className="tabular-nums">${remaining.toFixed(2)}</span>
          </li>
        </ul>

        {closed ? (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">
            <p>
              {bill.status === "cancelled"
                ? "This payment request is no longer open."
                : "This payment is complete."}
            </p>
            {admitCode && admitHref ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-center">
                <p className="font-semibold text-emerald-900">Admit code</p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-wider text-hh-dark">
                  {admitCode}
                </p>
                <Link href={admitHref} className="mt-2 inline-block text-hh-primary underline">
                  Open ticket QR
                </Link>
                {lightShowHref ? (
                  <Link
                    href={lightShowHref}
                    className="mt-2 block text-hh-primary underline"
                  >
                    Join the flashlight show
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border bg-white p-5">
            {isDouble ? (
              <>
                <div>
                  <Label htmlFor="attendeeName">Attending student&apos;s first and last name</Label>
                  <Input
                    id="attendeeName"
                    className="mt-1"
                    required
                    maxLength={120}
                    value={attendeeName}
                    onChange={(e) => {
                      setAttendeeName(e.target.value);
                      setAttendeeConfirmed(false);
                    }}
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Paying for someone else? Enter the name of the student who will attend.
                  </p>
                  <label className="mt-2 flex items-start gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4"
                      checked={attendeeConfirmed}
                      onChange={(e) => setAttendeeConfirmed(e.target.checked)}
                    />
                    I confirm this is the student attending the event.
                  </label>
                </div>
                <div className="border-t pt-4">
                  <GuestDetailsFields
                    idPrefix="guest"
                    value={guest}
                    onChange={setGuest}
                    outsideHint="The organizer must approve guests from another school. The guest pass stays locked until then."
                  />
                </div>
              </>
            ) : collectStudentName ? (
              <div>
                <Label htmlFor="studentName">
                  {studentNameLocked
                    ? "Participant name"
                    : "Payment is for (optional)"}
                </Label>
                <Input
                  id="studentName"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="mt-1"
                  readOnly={studentNameLocked}
                  aria-readonly={studentNameLocked || undefined}
                />
                {studentNameLocked ? (
                  <p className="mt-1 text-xs text-slate-500">
                    Prefilled from this participant&apos;s pay link.
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Optional. Who this payment is on behalf of (helps the
                    organizer match payments).
                  </p>
                )}
              </div>
            ) : null}
            <div>
              <Label htmlFor="payerName">Your name</Label>
              <Input
                id="payerName"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="payerEmail">
                {isEventTicket ? TICKET_RECEIPT_EMAIL_LABEL : "Email (optional receipt)"}
              </Label>
              <Input
                id="payerEmail"
                type="email"
                value={payerEmail}
                onChange={(e) => setPayerEmail(e.target.value)}
                className="mt-1"
                required={isEventTicket}
                autoComplete="email"
                aria-describedby={isEventTicket ? "payerEmail-hint" : undefined}
              />
              {isEventTicket ? (
                <p id="payerEmail-hint" className="mt-1 text-xs text-slate-500">
                  {needsApprovalEmail
                    ? "We will email your ticket receipt and your guest approval update here."
                    : "We will email your ticket receipt here so you can find your ticket later."}
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="payerPhone">Mobile phone (optional)</Label>
              <Input
                id="payerPhone"
                value={payerPhone}
                onChange={(e) => setPayerPhone(e.target.value)}
                className="mt-1"
                placeholder="(555) 123-4567"
              />
            </div>
            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium text-slate-800">Pay with</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={paymentMethod === "card"}
                  onChange={() => setPaymentMethod("card")}
                />
                Card · {programPaymentCardFeeDescription()}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={paymentMethod === "us_bank_account"}
                  onChange={() => setPaymentMethod("us_bank_account")}
                />
                Bank account (ACH) · 1% Electronic Payment Fee
              </label>
            </fieldset>
            <p className="text-sm text-slate-700">
              {payerCoversEpf ? (
                <>
                  Electronic Payment Fee (${breakdown.electronicPaymentFee.toFixed(2)}){" "}
                  is included in your total so {schoolName} receives $
                  {remaining.toFixed(2)}.
                </>
              ) : (
                <>
                  Electronic Payment Fee (${breakdown.electronicPaymentFee.toFixed(2)}){" "}
                  is deducted from the amount due. You pay $
                  {breakdown.totalCharged.toFixed(2)}; the organization receives $
                  {breakdown.orgAllocation.toFixed(2)}.
                </>
              )}
            </p>
            <p className="text-xs text-slate-500">{SALES_TAX_ORG_RESPONSIBILITY}</p>
            {error ? (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            ) : null}
            <Button
              className="w-full bg-hh-primary text-white hover:bg-hh-primary/90"
              disabled={loading}
              onClick={() => void pay()}
            >
              {loading
                ? "Redirecting…"
                : isDouble
                  ? `Pay for double ticket — $${breakdown.totalCharged.toFixed(2)}`
                  : isEventTicket
                  ? `Pay for ticket — $${breakdown.totalCharged.toFixed(2)}`
                  : `Continue — pay $${breakdown.totalCharged.toFixed(2)}`}
            </Button>
            {isEventTicket && parentPayHref ? (
              <p className="text-center text-sm">
                <Link href={parentPayHref} className="text-hh-primary underline">
                  Have a parent pay
                </Link>
              </p>
            ) : null}
          </div>
        )}

        {accountPrompt}

        {pageUrl && !(isEventTicket && closed) ? (
          <CheckoutQrBlock
            pageUrl={pageUrl}
            title={
              isEventTicket
                ? "A parent can scan this to open the same ticket payment page."
                : "Scan to open this payment page. The link does not include student contact details."
            }
            printHref={`/pay/${encodeURIComponent(bill.token)}/print`}
          />
        ) : null}
        <AppStoreLinks
          description={
            isEventTicket
              ? "Download the app to keep this ticket and event details with your payments and fundraising."
              : "Download the app to keep this payment with your tickets, events, and fundraising."
          }
        />
      </main>
    </div>
  );
}
