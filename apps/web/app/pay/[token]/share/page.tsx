import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { loadTicketEventInfo } from "@/lib/ticket-event-info";
import { loadPassesForBills } from "@/lib/event-passes";
import { doubleOfferForBill } from "@/lib/event-pass-ops";
import { checkoutDraftFromBill } from "@/lib/checkout-draft";
import { createAdminClient } from "@/lib/supabase/admin";
import { saveTicketPrompt } from "@/components/save-ticket-prompt";
import PayLinkShareClient from "./share-client";
import {
  fulfillFreeEventTicket,
  loadEventTicketByBillId,
} from "@/lib/event-tickets";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";
import {
  eventPassPath,
  formatAdmitCodeDisplay,
  paymentCampaignKind,
} from "@heart-and-hustle/shared";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Share Pay Link",
    robots: { index: false, follow: false },
  };
}

export default async function PayLinkSharePage({
  params,
}: {
  params: { token: string };
}) {
  const token = params.token;
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select(
      "id, title, student_name, payment_account_id, payment_campaign_id, unique_link_token, status, kind, checkout_ticket_choice, checkout_guest_first_name, checkout_guest_last_name, checkout_guest_outside, checkout_guest_school"
    )
    .eq("unique_link_token", token)
    .maybeSingle();
  if (!bill) notFound();
  if (bill.payment_campaign_id && ["paid", "refunded", "cancelled"].includes(bill.status as string)) {
    const [pass] = await loadPassesForBills([bill.id as string]);
    if (pass) redirect(eventPassPath(pass.pass_token));
  }
  if (bill.status === "cancelled") notFound();

  let organizationName = "Organization";
  let programName: string | null = null;
  let campaignTitle = (bill.title as string) || "Payment";
  let campaignKind: "payment" | "event" = "payment";
  if (bill.payment_account_id) {
    const { data: acct } = await admin
      .from("payment_accounts")
      .select("organization_name, program_name, status")
      .eq("id", bill.payment_account_id)
      .maybeSingle();
    if (!acct || acct.status === "cancelled") notFound();
    organizationName = acct.organization_name as string;
    programName = (acct.program_name as string | null) ?? null;
  }
  if (bill.payment_campaign_id) {
    const first = await admin
      .from("payment_campaigns")
      .select("title, kind")
      .eq("id", bill.payment_campaign_id)
      .maybeSingle();
    let camp = first.data as { title?: string | null; kind?: string | null } | null;
    if (first.error?.message?.includes("kind")) {
      const fallback = await admin
        .from("payment_campaigns")
        .select("title")
        .eq("id", bill.payment_campaign_id)
        .maybeSingle();
      camp = fallback.data as { title?: string | null } | null;
    }
    if (camp?.title) campaignTitle = camp.title as string;
    campaignKind = paymentCampaignKind(camp?.kind);
  }
  const isEventTicket =
    campaignKind === "event" || bill.kind === "event_ticket";

  const { data: lines } = await admin
    .from("program_bill_lines")
    .select("quantity, unit_amount")
    .eq("bill_id", bill.id);
  const singleAmount = (lines ?? []).reduce(
    (s, l) => s + Number(l.quantity) * Number(l.unit_amount),
    0
  );
  const draft = checkoutDraftFromBill(bill);
  const offeredDouble = isEventTicket ? await doubleOfferForBill(bill) : null;
  const doublePrice =
    draft.ticketChoice === "double" ? offeredDouble : null;
  const amountDue = doublePrice ?? singleAmount;
  const ticketChoiceLabel =
    offeredDouble == null
      ? null
      : doublePrice != null
        ? "Double ticket"
        : "Single ticket";

  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.hearthustlefund.com";
  const payUrl = `${base}/pay/${encodeURIComponent(token)}`;
  const studentName =
    (bill.student_name as string | null | undefined)?.trim() ||
    "Participant";
  if (amountDue === 0) {
    await fulfillFreeEventTicket(bill.id as string);
  }
  const paidBill = amountDue === 0 || bill.status === "paid";
  const loadedTicket = paidBill
    ? await loadEventTicketByBillId(bill.id as string)
    : null;
  const ticket =
    loadedTicket && loadedTicket.status !== "void" ? loadedTicket : null;
  if (ticket && (await loadTicketEventInfo(ticket.campaignId)).eventEnded) {
    redirect(`/admit/${encodeURIComponent(ticket.admitCode)}`);
  }
  const admitUrl = ticket
    ? `${base}/admit/${encodeURIComponent(ticket.admitCode)}`
    : null;
  const lightShow = bill.payment_campaign_id
    ? await publicLightShowStateForCampaign(bill.payment_campaign_id as string)
    : null;
  const lightShowHref =
    ticket && lightShow?.enabled
      ? `/show/${encodeURIComponent(lightShow.joinCode)}`
      : null;

  return (
    <PayLinkShareClient
      payUrl={payUrl}
      studentName={studentName}
      amountDue={amountDue}
      campaignTitle={campaignTitle}
      organizationName={organizationName}
      programName={programName}
      printHref={`/pay/${encodeURIComponent(token)}/print`}
      admitUrl={admitUrl}
      lightShowHref={lightShowHref}
      admitCode={ticket ? formatAdmitCodeDisplay(ticket.admitCode) : null}
      ticketStatus={ticket?.status ?? null}
      isEventTicket={isEventTicket}
      ticketChoiceLabel={ticketChoiceLabel}
      payHref={`/pay/${encodeURIComponent(token)}`}
      accountPrompt={ticket ? await saveTicketPrompt(token) : null}
    />
  );
}
