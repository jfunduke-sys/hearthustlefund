import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { loadTicketEventInfo } from "@/lib/ticket-event-info";
import { loadEventPassSettings, loadPublicPassesForBill } from "@/lib/event-passes";
import { billHasSettledDoubleOrder, doubleOfferForBill } from "@/lib/event-pass-ops";
import { checkoutDraftFromBill } from "@/lib/checkout-draft";
import { hasPriorPaidEventTicket } from "@/lib/duplicate-event-ticket";
import { createAdminClient } from "@/lib/supabase/admin";
import { markProgramBillViewed } from "@/app/actions/program-bills";
import PayForm from "./pay-form";
import { saveTicketPrompt } from "@/components/save-ticket-prompt";
import {
  fulfillFreeEventTicket,
  loadEventTicketByBillId,
} from "@/lib/event-tickets";
import { sumActiveProgramPayments } from "@/lib/program-payment-totals";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";
import {
  DUPLICATE_EVENT_TICKET_WARNING,
  formatAdmitCodeDisplay,
  paymentCampaignKind,
} from "@heart-and-hustle/shared";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Pay",
    robots: { index: false, follow: false },
  };
}

export default async function PayPage({
  params,
}: {
  params: { token: string };
}) {
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("*")
    .eq("unique_link_token", params.token)
    .maybeSingle();
  if (!bill) notFound();

  await markProgramBillViewed(bill.id);

  let schoolName = "Organization";
  let teamName = "Program";
  let logoUrl: string | null = null;
  /** Payment campaigns default: payer covers EPF (added on top). */
  let payerCoversEpf = true;
  let campaignKind: "payment" | "event" = "payment";
  if (bill.payment_account_id) {
    const { data: acct } = await admin
      .from("payment_accounts")
      .select("organization_name, program_name, status")
      .eq("id", bill.payment_account_id)
      .maybeSingle();
    if (!acct || acct.status === "cancelled") notFound();
    schoolName = acct.organization_name;
    teamName = acct.program_name;
    if (bill.payment_campaign_id) {
      const { data: camp, error: campErr } = await admin
        .from("payment_campaigns")
        .select("logo_url, payer_covers_epf, kind")
        .eq("id", bill.payment_campaign_id)
        .maybeSingle();
      if (!campErr && camp) {
        logoUrl = (camp.logo_url as string | null | undefined) ?? null;
        payerCoversEpf = camp.payer_covers_epf !== false;
        campaignKind = paymentCampaignKind(
          (camp as { kind?: string | null }).kind
        );
      } else if (campErr?.message?.includes("payer_covers_epf")) {
        const { data: campLogo } = await admin
          .from("payment_campaigns")
          .select("logo_url, kind")
          .eq("id", bill.payment_campaign_id)
          .maybeSingle();
        logoUrl = (campLogo?.logo_url as string | null | undefined) ?? null;
        campaignKind = paymentCampaignKind(
          (campLogo as { kind?: string | null } | null)?.kind
        );
      } else if (campErr?.message?.includes("kind")) {
        const { data: campNoKind } = await admin
          .from("payment_campaigns")
          .select("logo_url, payer_covers_epf")
          .eq("id", bill.payment_campaign_id)
          .maybeSingle();
        logoUrl = (campNoKind?.logo_url as string | null | undefined) ?? null;
        payerCoversEpf = campNoKind?.payer_covers_epf !== false;
      }
    }
  } else if (bill.fundraiser_id) {
    const { data: fr } = await admin
      .from("fundraisers")
      .select("id, school_name, team_name, status")
      .eq("id", bill.fundraiser_id)
      .single();
    if (!fr) notFound();
    schoolName = fr.school_name;
    teamName = fr.team_name;
  } else {
    notFound();
  }

  const { data: lines } = await admin
    .from("program_bill_lines")
    .select("description, quantity, unit_amount, sort_order")
    .eq("bill_id", bill.id)
    .order("sort_order");
  const stated = (lines ?? []).reduce(
    (s, l) => s + Number(l.quantity) * Number(l.unit_amount),
    0
  );
  const paid = await sumActiveProgramPayments(admin, bill.id as string);
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  const pageUrl = base ? `${base}/pay/${encodeURIComponent(params.token)}` : "";

  const studentName =
    (bill.student_name as string | null | undefined)?.trim() || null;
  const participantId =
    (bill.payment_campaign_participant_id as string | null | undefined) ?? null;
  const studentNameLocked = Boolean(participantId && studentName);
  if (stated === 0) {
    await fulfillFreeEventTicket(bill.id as string);
  }
  const loadedTicket =
    bill.status === "paid" || stated === 0
      ? await loadEventTicketByBillId(bill.id as string)
      : null;
  const ticket =
    loadedTicket && loadedTicket.status !== "void" ? loadedTicket : null;
  if (ticket && (await loadTicketEventInfo(ticket.campaignId)).eventEnded) {
    redirect(`/admit/${encodeURIComponent(ticket.admitCode)}`);
  }
  const isEventTicket =
    campaignKind === "event" || bill.kind === "event_ticket";
  let doublePrice: number | null = null;
  if (isEventTicket && bill.payment_campaign_id) {
    const passes =
      loadedTicket || bill.status === "refunded" || bill.status === "cancelled"
        ? await loadPublicPassesForBill(bill.id as string)
        : null;
    if (passes?.passes[0]) redirect(passes.passes[0].passPath);
    if (bill.status !== "paid" && stated > 0 && !(await billHasSettledDoubleOrder(bill.id as string))) {
      doublePrice = await doubleOfferForBill(bill);
    }
  }
  const lightShow = bill.payment_campaign_id
    ? await publicLightShowStateForCampaign(bill.payment_campaign_id as string)
    : null;
  const draft = checkoutDraftFromBill(bill);
  const duplicateTicket =
    isEventTicket && bill.status !== "paid" && bill.status !== "cancelled"
      ? await hasPriorPaidEventTicket({
          billId: bill.id as string,
          token: params.token,
          email: (bill.payer_email as string | null) ?? null,
        })
      : false;

  return (
    <PayForm
      bill={{
        id: bill.id,
        token: bill.unique_link_token,
        kind: bill.kind,
        status: bill.status,
        title: bill.title,
        description: bill.description,
        payerName: bill.payer_name,
        payerEmail: bill.payer_email,
        dueDate: bill.due_date,
        studentName,
      }}
      schoolName={schoolName}
      teamName={teamName}
      logoUrl={logoUrl}
      payerCoversEpf={payerCoversEpf}
      collectStudentName={Boolean(bill.payment_account_id)}
      studentNamePrefill={studentName}
      studentNameLocked={studentNameLocked}
      lines={lines ?? []}
      stated={stated}
      paid={paid}
      pageUrl={pageUrl}
      admitCode={ticket ? formatAdmitCodeDisplay(ticket.admitCode) : null}
      admitHref={
        ticket ? `/admit/${encodeURIComponent(ticket.admitCode)}` : null
      }
      lightShowHref={
        ticket && lightShow?.enabled
          ? `/show/${encodeURIComponent(lightShow.joinCode)}`
          : null
      }
      isEventTicket={isEventTicket}
      doublePrice={doublePrice}
      doubleMemo={doublePrice != null && bill.payment_campaign_id ? (await loadEventPassSettings(bill.payment_campaign_id as string)).doubleMemo : null}
      accountPrompt={ticket && (bill.status === "paid" || stated === 0) ? await saveTicketPrompt(params.token) : null}
      savedTicketChoice={doublePrice != null ? draft.ticketChoice : null}
      savedGuest={doublePrice != null ? draft.guest : null}
      shareHref={
        bill.status !== "paid" && bill.status !== "cancelled"
          ? `/pay/${encodeURIComponent(params.token)}/share`
          : null
      }
      duplicateTicketWarning={duplicateTicket ? DUPLICATE_EVENT_TICKET_WARNING : null}
    />
  );
}
