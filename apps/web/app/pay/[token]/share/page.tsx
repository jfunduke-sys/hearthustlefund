import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import PayLinkShareClient from "./share-client";
import {
  fulfillFreeEventTicket,
  loadEventTicketByBillId,
} from "@/lib/event-tickets";
import { formatAdmitCodeDisplay } from "@heart-and-hustle/shared";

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
      "id, title, student_name, payment_account_id, payment_campaign_id, unique_link_token, status"
    )
    .eq("unique_link_token", token)
    .maybeSingle();
  if (!bill) notFound();
  if (bill.status === "cancelled") notFound();

  let organizationName = "Organization";
  let programName: string | null = null;
  let campaignTitle = (bill.title as string) || "Payment";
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
    const { data: camp } = await admin
      .from("payment_campaigns")
      .select("title")
      .eq("id", bill.payment_campaign_id)
      .maybeSingle();
    if (camp?.title) campaignTitle = camp.title as string;
  }

  const { data: lines } = await admin
    .from("program_bill_lines")
    .select("quantity, unit_amount")
    .eq("bill_id", bill.id);
  const amountDue = (lines ?? []).reduce(
    (s, l) => s + Number(l.quantity) * Number(l.unit_amount),
    0
  );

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
  const ticket = paidBill
    ? await loadEventTicketByBillId(bill.id as string)
    : null;
  const admitUrl = ticket
    ? `${base}/admit/${encodeURIComponent(ticket.admitCode)}`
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
      admitCode={ticket ? formatAdmitCodeDisplay(ticket.admitCode) : null}
      ticketStatus={ticket?.status ?? null}
    />
  );
}
