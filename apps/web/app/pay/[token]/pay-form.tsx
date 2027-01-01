"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GuestPageHeader } from "@/components/guest-page-header";
import { loadStripe } from "@stripe/stripe-js";
import { BRAND, MIN_DONATION_DOLLARS } from "@/lib/brand";
import {
  TICKET_RECEIPT_EMAIL_LABEL,
  TICKET_RECEIPT_EMAIL_REQUIRED,
  normalizeTicketReceiptEmail,
  computeProgramPaymentCheckout,
  parseAttendingStudentName,
  parseGuestDetails,
  parsePersonName,
  personNameFromParts,
  joinPersonName,
  formatProgramBillStatus,
  programPaymentCardFeeDescription,
  DUPLICATE_EVENT_TICKET_WARNING,
  type CheckoutPaymentMethod,
  type FeePaymentMode,
  type ProgramBillKind,
  type ProgramBillStatus,
} from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckoutQrBlock } from "@/components/checkout-qr";
import { ApprovalMemo } from "@/components/approval-memo";
import { normalizePhoneDigits } from "@/lib/phone";
import { EMPTY_GUEST, GuestDetailsFields, type GuestDraft } from "@/components/guest-details-fields";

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
  shareHref?: string | null;
  /** Saved Single/Double choice and guest details for a shared payment link. */
  savedTicketChoice?: "single" | "double" | null;
  savedGuest?: GuestDraft | null;
  /** Full price for a double ticket when the event offers one. */
  doublePrice?: number | null;
  /** Organizer memo for outside guests who need approval. */
  doubleMemo?: string | null;
  /** Offer to save a paid ticket to an account. */
  accountPrompt?: React.ReactNode;
  /** Same name and email already bought a ticket for this event. */
  duplicateTicketWarning?: string | null;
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
  shareHref = null,
  savedTicketChoice = null,
  savedGuest = null,
  doublePrice = null,
  doubleMemo = null,
  accountPrompt = null,
  duplicateTicketWarning = null,
}: Props) {
  const router = useRouter();
  const singleRemaining = Math.round((stated - paid) * 100) / 100;
  const closed =
    bill.status === "cancelled" ||
    bill.status === "paid" ||
    singleRemaining < MIN_DONATION_DOLLARS;
  const offersDouble = doublePrice != null && !closed;
  const [ticketChoice, setTicketChoice] = useState<"single" | "double">(
    offersDouble && savedTicketChoice === "double" ? "double" : "single"
  );
  const [attendeeName, setAttendeeName] = useState(studentNamePrefill ?? bill.studentName ?? "");
  const [attendeeConfirmed, setAttendeeConfirmed] = useState(false);
  const [guest, setGuest] = useState<GuestDraft>(savedGuest ?? EMPTY_GUEST);
  const isDouble = offersDouble && ticketChoice === "double";
  const remaining = isDouble ? doublePrice! : singleRemaining;
  const needsApprovalEmail = isDouble && guest.outsideSchool;
  const draftTimer = useRef<number | null>(null);

  const initialStudent = personNameFromParts({
    fullName: studentNamePrefill ?? bill.studentName ?? "",
  });
  const savedPayer = personNameFromParts({ fullName: bill.payerName ?? "" });
  const initialPayer =
    savedPayer.firstName && savedPayer.lastName ? savedPayer : initialStudent;
  const [payerFirstName, setPayerFirstName] = useState(initialPayer.firstName);
  const [payerLastName, setPayerLastName] = useState(initialPayer.lastName);
  const [payerEmail, setPayerEmail] = useState(bill.payerEmail ?? "");
  const [payerPhone, setPayerPhone] = useState("");
  const [studentFirstName, setStudentFirstName] = useState(initialStudent.firstName);
  const [studentLastName, setStudentLastName] = useState(initialStudent.lastName);
  const studentName = joinPersonName(studentFirstName, studentLastName);
  const [paymentMethod, setPaymentMethod] =
    useState<CheckoutPaymentMethod>("card");
  const [loading, setLoading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState(duplicateTicketWarning);

  async function saveDraft(choice: "single" | "double", nextGuest: GuestDraft) {
    if (!isEventTicket || closed) return;
    await fetch("/api/public/checkout-draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        billId: bill.id,
        token: bill.token,
        ticketChoice: choice,
        guest: nextGuest,
      }),
    }).catch(() => undefined);
  }

  function queueDraft(choice: "single" | "double", nextGuest: GuestDraft) {
    if (!isEventTicket || closed || !offersDouble) return;
    if (draftTimer.current) window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      void saveDraft(choice, nextGuest);
    }, 400);
  }

  useEffect(() => {
    return () => {
      if (draftTimer.current) window.clearTimeout(draftTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!isEventTicket || closed) return;
    const email = payerEmail.trim();
    if (!email) {
      setDuplicateWarning(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetch("/api/public/duplicate-event-ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: bill.id,
          token: bill.token,
          email,
        }),
      })
        .then((res) => res.json())
        .then((body: { duplicate?: boolean }) => {
          setDuplicateWarning(body.duplicate ? DUPLICATE_EVENT_TICKET_WARNING : null);
        })
        .catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [bill.id, bill.token, closed, isEventTicket, payerEmail]);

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
    const parsedPayer = parsePersonName(
      { firstName: payerFirstName, lastName: payerLastName },
      "payer"
    );
    if (!parsedPayer.ok) {
      setError(parsedPayer.error);
      return;
    }
    if (collectStudentName && studentNameLocked && !studentName.trim()) {
      setError("Participant name is required on this pay link.");
      return;
    }
    if (collectStudentName && !studentNameLocked && (studentFirstName.trim() || studentLastName.trim())) {
      const parsedStudent = parsePersonName(
        { firstName: studentFirstName, lastName: studentLastName },
        "participant"
      );
      if (!parsedStudent.ok) {
        setError(parsedStudent.error);
        return;
      }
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
      if (isEventTicket && offersDouble) {
        await saveDraft(isDouble ? "double" : "single", guest);
      }
      const res = await fetch("/api/create-program-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billId: bill.id,
          token: bill.token,
          feePaymentMode: feeMode,
          paymentMethod, // fee mode is campaign-controlled; server enforces it
          payer_name: parsedPayer.value.fullName,
          payer_first_name: parsedPayer.value.firstName,
          payer_last_name: parsedPayer.value.lastName,
          payer_email: payerEmail.trim() || null,
          payer_phone: digits.length >= 10 ? digits : null,
          student_name: collectStudentName ? studentName.trim() || null : null,
          student_first_name: collectStudentName ? studentFirstName.trim() || null : null,
          student_last_name: collectStudentName ? studentLastName.trim() || null : null,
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

  async function sharePaymentLink() {
    if (!shareHref) return;
    setError(null);
    if (isDouble) {
      const attendee = parseAttendingStudentName(attendeeName);
      const parsedGuest = parseGuestDetails(guest);
      const problem = !attendee.ok
        ? attendee.error
        : !parsedGuest.ok
          ? parsedGuest.error
          : null;
      if (problem) {
        setError(problem);
        return;
      }
    }
    setSharing(true);
    try {
      if (isEventTicket && offersDouble) {
        await saveDraft(isDouble ? "double" : "single", guest);
      }
      router.push(shareHref);
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <GuestPageHeader />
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
        {isEventTicket && !closed && duplicateWarning ? (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
            {duplicateWarning}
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
                      queueDraft(value, guest);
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

        {!closed && isDouble ? (
          <div className="space-y-4 rounded-xl border bg-white p-5">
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
            <div className="space-y-3 border-t pt-4">
              <GuestDetailsFields
                idPrefix="guest"
                value={guest}
                onChange={(next) => {
                  setGuest(next);
                  queueDraft("double", next);
                }}
                outsideHint="The organizer must approve guests from another school. The guest pass stays locked until then."
              />
              {needsApprovalEmail && doubleMemo ? <ApprovalMemo memo={doubleMemo} /> : null}
            </div>
          </div>
        ) : !closed && collectStudentName ? (
          <div className="rounded-xl border bg-white p-5">
            <Label>
              {studentNameLocked
                ? "Participant name"
                : "Payment is for (optional)"}
            </Label>
            <div className="mt-1 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="studentFirstName">First name</Label>
                <Input
                  id="studentFirstName"
                  value={studentFirstName}
                  onChange={(e) => setStudentFirstName(e.target.value)}
                  className="mt-1"
                  readOnly={studentNameLocked}
                  aria-readonly={studentNameLocked || undefined}
                />
              </div>
              <div>
                <Label htmlFor="studentLastName">Last name</Label>
                <Input
                  id="studentLastName"
                  value={studentLastName}
                  onChange={(e) => setStudentLastName(e.target.value)}
                  className="mt-1"
                  readOnly={studentNameLocked}
                  aria-readonly={studentNameLocked || undefined}
                />
              </div>
            </div>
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

        <ul aria-label="Order summary" className="divide-y rounded-xl border bg-white text-sm">
          {(isDouble
            ? [{ description: `${bill.title} · Double ticket`, quantity: 1, unit_amount: remaining }]
            : lines
          ).map((l, i) => (
            <li key={i} className="flex justify-between gap-4 px-4 py-3">
              <span>
                {l.description}
                {Number(l.quantity) !== 1 ? ` × ${l.quantity}` : ""}
              </span>
              <span className="tabular-nums">
                ${(Number(l.quantity) * Number(l.unit_amount)).toFixed(2)}
              </span>
            </li>
          ))}
          {closed ? (
            <li className="flex justify-between px-4 py-3 font-semibold">
              <span>Amount due</span>
              <span className="tabular-nums">${remaining.toFixed(2)}</span>
            </li>
          ) : (
            <>
              {paid > 0 ? (
                <li className="flex justify-between gap-4 px-4 py-3">
                  <span>Already paid</span>
                  <span className="tabular-nums">−${paid.toFixed(2)}</span>
                </li>
              ) : null}
              {payerCoversEpf ? (
                <li className="flex justify-between gap-4 px-4 py-3">
                  <span>Electronic Payment Fee</span>
                  <span className="tabular-nums">${breakdown.electronicPaymentFee.toFixed(2)}</span>
                </li>
              ) : null}
              <li className="flex justify-between gap-4 px-4 py-3 text-base font-bold text-hh-dark">
                <span>Total</span>
                <span className="tabular-nums">${breakdown.totalCharged.toFixed(2)}</span>
              </li>
            </>
          )}
        </ul>

        {!closed && shareHref ? (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            disabled={sharing}
            onClick={() => void sharePaymentLink()}
          >
            {sharing ? "Opening share page…" : "Share Payment Link"}
          </Button>
        ) : null}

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
            <div>
              <Label>Payer name</Label>
              {initialStudent.firstName || initialStudent.lastName ? (
                <p className="mt-1 text-xs text-slate-500">
                  Prefilled with the participant name. Change it if a parent or guardian is paying.
                </p>
              ) : null}
              <div className="mt-1 grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="payerFirstName">First name</Label>
                  <Input
                    id="payerFirstName"
                    value={payerFirstName}
                    onChange={(e) => setPayerFirstName(e.target.value)}
                    className="mt-1"
                    autoComplete="given-name"
                  />
                </div>
                <div>
                  <Label htmlFor="payerLastName">Last name</Label>
                  <Input
                    id="payerLastName"
                    value={payerLastName}
                    onChange={(e) => setPayerLastName(e.target.value)}
                    className="mt-1"
                    autoComplete="family-name"
                  />
                </div>
              </div>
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
                aria-describedby={
                  isEventTicket
                    ? duplicateWarning
                      ? "payerEmail-hint payerEmail-duplicate"
                      : "payerEmail-hint"
                    : undefined
                }
              />
              {isEventTicket ? (
                <p id="payerEmail-hint" className="mt-1 text-xs text-slate-500">
                  {needsApprovalEmail
                    ? "We will email your ticket receipt and your guest approval update here."
                    : "We will email your ticket receipt here so you can find your ticket later."}
                </p>
              ) : null}
              {isEventTicket && duplicateWarning ? (
                <p id="payerEmail-duplicate" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
                  {duplicateWarning}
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
          </div>
        )}

        {accountPrompt}

        {pageUrl && !(isEventTicket && closed) ? (
          <CheckoutQrBlock
            pageUrl={pageUrl}
            title={
              isEventTicket
                ? "A parent/guardian can scan this to open the same ticket payment page."
                : "Scan to open this payment page. The link does not include student contact details."
            }
            printHref={`/pay/${encodeURIComponent(bill.token)}/print`}
          />
        ) : null}
      </main>
    </div>
  );
}
