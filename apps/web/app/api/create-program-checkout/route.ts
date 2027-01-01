import { NextResponse } from "next/server";
import Stripe from "stripe";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { eventHasCapacity } from "@/lib/event-tickets";
import { sumActiveProgramPayments } from "@/lib/program-payment-totals";
import {
  EventPassError,
  attachDoubleOrderSession,
  billHasSettledDoubleOrder,
  createDoubleOrder,
  openDoubleOrderSessions,
} from "@/lib/event-pass-ops";
import {
  HH_PRODUCT_PROGRAM_PAYMENT,
  TICKET_RECEIPT_EMAIL_REQUIRED,
  normalizeTicketReceiptEmail,
  computeProgramPaymentCheckout,
  parsePersonName,
  paymentCampaignAcceptsNewPayments,
  paymentCampaignShouldAutoClose,
  eventShouldAutoClose,
  type CheckoutPaymentMethod,
  type FeePaymentMode,
} from "@heart-and-hustle/shared";

const bodySchema = z.object({
  billId: z.string().uuid(),
  token: z.string().min(8),
  feePaymentMode: z
    .enum(["donor_covered", "deducted_from_donation"])
    .optional(),
  paymentMethod: z.enum(["card", "us_bank_account"]).optional(),
  payer_name: z.string().nullable().optional(),
  payer_first_name: z.string().nullable().optional(),
  payer_last_name: z.string().nullable().optional(),
  payer_email: z.string().nullable().optional(),
  payer_phone: z.string().nullable().optional(),
  student_name: z.string().nullable().optional(),
  student_first_name: z.string().nullable().optional(),
  student_last_name: z.string().nullable().optional(),
  doubleTicket: z
    .object({
      attendeeName: z.string().max(200),
      attendeeConfirmed: z.boolean(),
      expectedPrice: z.number().nullable().optional(),
      guest: z.object({
        firstName: z.string().max(100),
        lastName: z.string().max(100),
        outsideSchool: z.boolean(),
        school: z.string().max(200).nullable().optional(),
      }),
    })
    .nullable()
    .optional(),
});

export async function POST(request: Request) {
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) {
    return NextResponse.json(
      { error: "Stripe is not configured" },
      { status: 500 }
    );
  }
  const stripe = new Stripe(sk);
  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const b = parsed.data;
  const admin = createAdminClient();

  const { data: bill } = await admin
    .from("program_bills")
    .select("*")
    .eq("id", b.billId)
    .eq("unique_link_token", b.token)
    .maybeSingle();
  if (!bill) {
    return NextResponse.json({ error: "Invalid payment link" }, { status: 400 });
  }
  if (bill.status === "cancelled") {
    return NextResponse.json({ error: "This request was cancelled." }, { status: 400 });
  }
  if (bill.status === "paid") {
    return NextResponse.json({ error: "This is already paid." }, { status: 400 });
  }

  let orgLabel = "Organization";
  let programLabel = "Program";
  /** Payment campaigns: default payer covers EPF (added on top). */
  let campaignPayerCoversEpf: boolean | null = null;
  let isEventTicket = bill.kind === "event_ticket";
  if (bill.payment_account_id) {
    const { data: acct } = await admin
      .from("payment_accounts")
      .select("organization_name, program_name, status")
      .eq("id", bill.payment_account_id)
      .maybeSingle();
    if (!acct || acct.status === "cancelled" || acct.status === "suspended") {
      return NextResponse.json(
        { error: "This program is not accepting payments." },
        { status: 400 }
      );
    }
    orgLabel = acct.organization_name;
    programLabel = acct.program_name;
    if (bill.payment_campaign_id) {
      const { data: campaign, error: campErr } = await admin
        .from("payment_campaigns")
        .select(
          "id, status, start_date, end_date, payer_covers_epf, kind, event_date, event_start_time, event_finish_time"
        )
        .eq("id", bill.payment_campaign_id)
        .maybeSingle();
      if (campErr?.message?.includes("payer_covers_epf")) {
        const { data: campFallback } = await admin
          .from("payment_campaigns")
          .select("id, status, start_date, end_date")
          .eq("id", bill.payment_campaign_id)
          .maybeSingle();
        if (
          campFallback &&
          !paymentCampaignAcceptsNewPayments({
            status: campFallback.status as string,
            startDate: campFallback.start_date as string | null,
            endDate: campFallback.end_date as string | null,
          })
        ) {
          return NextResponse.json(
            { error: "This payment campaign is closed or outside its dates." },
            { status: 400 }
          );
        }
        campaignPayerCoversEpf = true;
      } else if (campaign) {
        campaignPayerCoversEpf = campaign.payer_covers_epf !== false;
        if ((campaign as { kind?: string | null }).kind === "event") isEventTicket = true;
        if (
          !paymentCampaignAcceptsNewPayments({
            status: campaign.status as string,
            startDate: campaign.start_date as string | null,
            endDate: campaign.end_date as string | null,
            kind: (campaign as { kind?: string | null }).kind,
            eventDate: (campaign as { event_date?: string | null }).event_date,
            eventStartTime: (campaign as { event_start_time?: string | null })
              .event_start_time,
            eventFinishTime: (campaign as { event_finish_time?: string | null })
              .event_finish_time,
          })
        ) {
          const kind = (campaign as { kind?: string | null }).kind;
          const shouldClose =
            kind === "event"
              ? eventShouldAutoClose({
                  status: campaign.status as string,
                  eventDate: (campaign as { event_date?: string | null })
                    .event_date,
                  eventStartTime: (
                    campaign as { event_start_time?: string | null }
                  ).event_start_time,
                  eventFinishTime: (
                    campaign as { event_finish_time?: string | null }
                  ).event_finish_time,
                })
              : paymentCampaignShouldAutoClose(
                  campaign.status as string,
                  campaign.end_date as string | null
                );
          if (shouldClose) {
            await admin
              .from("payment_campaigns")
              .update({
                status: "closed",
                closed_at: new Date().toISOString(),
              })
              .eq("id", campaign.id)
              .eq("status", "open");
          }
          return NextResponse.json(
            { error: "This payment campaign is closed or outside its dates." },
            { status: 400 }
          );
        }
      }
    } else {
      // Account-level bills without a campaign: still default payer covers.
      campaignPayerCoversEpf = true;
    }
  } else if (bill.fundraiser_id) {
    const { data: fr } = await admin
      .from("fundraisers")
      .select("id, school_name, team_name, status")
      .eq("id", bill.fundraiser_id)
      .single();
    if (!fr || fr.status === "cancelled") {
      return NextResponse.json(
        { error: "This program is not accepting payments." },
        { status: 400 }
      );
    }
    orgLabel = fr.school_name;
    programLabel = fr.team_name;
  } else {
    return NextResponse.json({ error: "Invalid payment link" }, { status: 400 });
  }

  if ((isEventTicket || b.doubleTicket) && bill.payment_campaign_id) {
    const receiptEmail = normalizeTicketReceiptEmail(b.payer_email);
    if (!receiptEmail) {
      return NextResponse.json({ error: TICKET_RECEIPT_EMAIL_REQUIRED }, { status: 400 });
    }
    b.payer_email = receiptEmail;
  }

  const { data: lines } = await admin
    .from("program_bill_lines")
    .select("quantity, unit_amount")
    .eq("bill_id", bill.id);
  const stated = (lines ?? []).reduce(
    (s, l) => s + Number(l.quantity) * Number(l.unit_amount),
    0
  );
  const already = await sumActiveProgramPayments(admin, bill.id as string);
  let remaining = Math.round((stated - already) * 100) / 100;
  let doubleOrder: Awaited<ReturnType<typeof createDoubleOrder>> | null = null;
  if (b.doubleTicket) {
    try {
      doubleOrder = await createDoubleOrder({
        bill,
        checkout: b.doubleTicket,
        payerEmail: b.payer_email,
      });
    } catch (e) {
      if (e instanceof EventPassError) {
        return NextResponse.json({ error: e.message }, { status: e.status });
      }
      console.error("[double ticket checkout]", e);
      return NextResponse.json({ error: "Could not start checkout." }, { status: 500 });
    }
    remaining = doubleOrder.price;
  } else if (
    bill.payment_campaign_id &&
    (bill.kind === "event_ticket" || remaining > 0)
  ) {
    const { data: camp } = await admin
      .from("payment_campaigns")
      .select("kind")
      .eq("id", bill.payment_campaign_id)
      .maybeSingle();
    if (camp?.kind === "event" || bill.kind === "event_ticket") {
      if (await billHasSettledDoubleOrder(bill.id as string)) {
        return NextResponse.json(
          { error: "This double ticket was refunded. Join the event again to buy a new ticket." },
          { status: 400 }
        );
      }
      const { data: existingTicket } = await admin
        .from("event_tickets")
        .select("id, status")
        .eq("program_bill_id", bill.id)
        .maybeSingle();
      if (
        (!existingTicket || existingTicket.status === "void") &&
        !(await eventHasCapacity(bill.payment_campaign_id as string))
      ) {
        return NextResponse.json(
          { error: "This event is at capacity." },
          { status: 400 }
        );
      }
    }
  }
  if (remaining < MIN_DONATION_DOLLARS) {
    return NextResponse.json(
      { error: `Amount due must be at least $${MIN_DONATION_DOLLARS}.` },
      { status: 400 }
    );
  }

  const paymentMethod: CheckoutPaymentMethod =
    b.paymentMethod === "us_bank_account" ? "us_bank_account" : "card";
  // Payment campaigns: fee mode comes from the campaign (default payer covers).
  // Fundraiser-linked program bills can still pass feePaymentMode from the client.
  const feeMode: FeePaymentMode =
    campaignPayerCoversEpf != null
      ? campaignPayerCoversEpf
        ? "donor_covered"
        : "deducted_from_donation"
      : b.feePaymentMode === "deducted_from_donation"
        ? "deducted_from_donation"
        : "donor_covered";

  const breakdown = computeProgramPaymentCheckout({
    statedAmount: remaining,
    feeMode,
    paymentMethod,
  });

  if (
    breakdown.orgAllocation < MIN_DONATION_DOLLARS &&
    feeMode === "deducted_from_donation"
  ) {
    return NextResponse.json(
      {
        error: `After the Electronic Payment Fee, the organization would receive less than $${MIN_DONATION_DOLLARS}. Increase the amount or cover the fee instead.`,
      },
      { status: 400 }
    );
  }

  const statedCents = Math.round(breakdown.statedDonation * 100);
  const epfCents = Math.round(breakdown.electronicPaymentFee * 100);
  const orgCents = Math.round(breakdown.orgAllocation * 100);
  const totalCents = Math.round(breakdown.totalCharged * 100);
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || "http://localhost:3000";

  const productName = doubleOrder
    ? `${String(bill.title)} · Double ticket`
    : String(bill.title);
  const line_items: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
  if (feeMode === "donor_covered") {
    line_items.push({
      price_data: {
        currency: "usd",
        product_data: {
          name: productName,
          description: `Payment to ${programLabel} at ${orgLabel} (not a donation)`,
        },
        unit_amount: statedCents,
      },
      quantity: 1,
    });
    if (epfCents > 0) {
      line_items.push({
        price_data: {
          currency: "usd",
          product_data: {
            name: "Electronic Payment Fee",
            description:
              paymentMethod === "us_bank_account"
                ? "1% Electronic Payment Fee (bank / ACH)"
                : "3.9% + $0.30 Electronic Payment Fee (card)",
          },
          unit_amount: epfCents,
        },
        quantity: 1,
      });
    }
  } else {
    line_items.push({
      price_data: {
        currency: "usd",
        product_data: {
          name: productName,
          description: "Amount after Electronic Payment Fee (not a donation)",
        },
        unit_amount: orgCents,
      },
      quantity: 1,
    });
    if (epfCents > 0) {
      line_items.push({
        price_data: {
          currency: "usd",
          product_data: {
            name: "Electronic Payment Fee",
            description: "Deducted from the stated amount",
          },
          unit_amount: epfCents,
        },
        quantity: 1,
      });
    }
  }

  const parsedPayer = parsePersonName(
    {
      firstName: b.payer_first_name,
      lastName: b.payer_last_name,
      fullName: b.payer_name,
    },
    "payer"
  );
  if (!parsedPayer.ok) {
    return NextResponse.json({ error: parsedPayer.error }, { status: 400 });
  }
  const billStudentName =
    typeof bill.student_name === "string" ? bill.student_name.trim() : "";
  const parsedStudent = parsePersonName(
    {
      firstName: b.student_first_name || bill.student_first_name,
      lastName: b.student_last_name || bill.student_last_name,
      fullName: doubleOrder?.holderName ?? (b.student_name?.trim() || billStudentName || ""),
    },
    "participant"
  );
  const studentName =
    doubleOrder?.holderName ??
    (parsedStudent.ok
      ? parsedStudent.value.fullName
      : (b.student_name?.trim() || billStudentName || "").slice(0, 120));
  const studentFirstName = parsedStudent.ok ? parsedStudent.value.firstName : "";
  const studentLastName = parsedStudent.ok ? parsedStudent.value.lastName : "";
  const participantId =
    typeof bill.payment_campaign_participant_id === "string"
      ? bill.payment_campaign_participant_id
      : "";

  if (bill.payment_account_id && !studentName) {
    return NextResponse.json(
      { error: "Enter the student name." },
      { status: 400 }
    );
  }

  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    line_items,
    success_url: `${base}/pay/${encodeURIComponent(b.token)}/thank-you?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pay/${encodeURIComponent(b.token)}`,
    metadata: {
      hh_product: HH_PRODUCT_PROGRAM_PAYMENT,
      bill_id: bill.id,
      fundraiser_id: bill.fundraiser_id ?? "",
      payment_account_id: bill.payment_account_id ?? "",
      payment_campaign_id: bill.payment_campaign_id ?? "",
      payment_campaign_participant_id: participantId,
      payer_name: parsedPayer.value.fullName,
      payer_first_name: parsedPayer.value.firstName,
      payer_last_name: parsedPayer.value.lastName,
      payer_email: b.payer_email ?? "",
      payer_phone: b.payer_phone ?? "",
      student_name: studentName,
      student_first_name: studentFirstName,
      student_last_name: studentLastName,
      fee_payment_mode: feeMode,
      checkout_payment_method: paymentMethod,
      stated_amount_cents: String(statedCents),
      electronic_payment_fee_cents: String(epfCents),
      hh_support_cents: "0",
      org_allocation_cents: String(orgCents),
      total_charged_cents: String(totalCents),
      amount_cents: String(orgCents),
      ...(doubleOrder ? { double_order_id: doubleOrder.orderId } : {}),
    },
  };

  if (paymentMethod === "us_bank_account") {
    sessionParams.payment_method_types = ["us_bank_account"];
    sessionParams.payment_method_options = {
      us_bank_account: {
        financial_connections: { permissions: ["payment_method"] },
      },
    };
  } else {
    sessionParams.payment_method_types = ["card"];
  }

  const payerEmail = b.payer_email?.trim() || "";
  if (payerEmail) {
    // customer_email pre-fills Checkout; receipt_email is what Stripe uses for
    // payment + refund receipt emails when those Dashboard toggles are on.
    sessionParams.customer_email = payerEmail;
    sessionParams.payment_intent_data = {
      ...(sessionParams.payment_intent_data ?? {}),
      receipt_email: payerEmail,
    };
  }

  if (doubleOrder) {
    // Close earlier unpaid double checkouts for this link.
    for (const id of await openDoubleOrderSessions(bill.id as string)) {
      await stripe.checkout.sessions.expire(id).catch(() => undefined);
    }
  }

  const session = await stripe.checkout.sessions.create(sessionParams);
  if (doubleOrder) await attachDoubleOrderSession(doubleOrder.orderId, session.id);
  return NextResponse.json({ sessionId: session.id });
}
