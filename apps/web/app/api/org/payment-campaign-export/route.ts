import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeCsv } from "@/lib/safe-output";
import { personNameFromParts } from "@heart-and-hustle/shared";
import { createClient } from "@/lib/supabase/server";
import { linkedPass, loadPassesForCampaign } from "@/lib/event-passes";


/**
 * CSV export for a payment campaign (record keeping).
 * Includes joined students/participants and payment rows.
 */
export async function GET(request: NextRequest) {
  const campaignId = request.nextUrl.searchParams.get("campaignId");
  if (!campaignId) {
    return NextResponse.json({ error: "Missing campaignId" }, { status: 400 });
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  let campaign: {
    id: string;
    title: string;
    payment_account_id: string;
    status: string;
    activity_name?: string | null;
  } | null = null;
  {
    const full = await admin
      .from("payment_campaigns")
      .select("id, title, activity_name, payment_account_id, status")
      .eq("id", campaignId)
      .maybeSingle();
    if (!full.error) {
      campaign = full.data;
    } else {
      const basic = await admin
        .from("payment_campaigns")
        .select("id, title, payment_account_id, status")
        .eq("id", campaignId)
        .maybeSingle();
      if (basic.error || !basic.data) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      campaign = basic.data;
    }
  }
  if (!campaign) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const accountId = campaign.payment_account_id as string;
  const { data: membership } = await admin
    .from("payment_account_members")
    .select("role")
    .eq("payment_account_id", accountId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (membership.role !== "owner") {
    const { data: campMem } = await admin
      .from("payment_campaign_members")
      .select("id")
      .eq("payment_campaign_id", campaignId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!campMem) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const appBase =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.hearthustlefund.com";

  const [
    { data: participants },
    { data: payments },
    { data: bills },
  ] = await Promise.all([
    admin
      .from("payment_campaign_participants")
      .select("id, full_name, first_name, last_name, email, phone, program_bill_id, created_at")
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: true }),
    admin
      .from("program_payments")
      .select(
        "id, bill_id, amount, student_name, student_first_name, student_last_name, payer_name, payer_first_name, payer_last_name, payer_email, payer_phone, checkout_payment_method, payment_campaign_participant_id, created_at, refunded_at"
      )
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: true }),
    admin
      .from("program_bills")
      .select(
        "id, title, status, student_name, student_first_name, student_last_name, payer_name, payer_first_name, payer_last_name, unique_link_token, payment_campaign_participant_id, kind, created_at"
      )
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: true }),
  ]);

  const billById = new Map(
    (bills ?? []).map((b) => [
      b.id as string,
      {
        title: b.title as string,
        status: b.status as string,
        token: b.unique_link_token as string,
        studentName: (b.student_name as string | null) ?? null,
        participantId:
          (b.payment_campaign_participant_id as string | null) ?? null,
      },
    ])
  );

  const paidByParticipant: Record<string, number> = {};
  const refundedParticipants = new Set<string>();
  for (const p of payments ?? []) {
    const pid = p.payment_campaign_participant_id as string | null;
    if (!pid) continue;
    if (p.refunded_at) {
      refundedParticipants.add(pid);
      continue;
    }
    paidByParticipant[pid] =
      (paidByParticipant[pid] ?? 0) + Number(p.amount || 0);
  }

  const header = [
    "record_type",
    "student_name",
    "payer_name",
    "payer_email",
    "payer_phone",
    "amount",
    "status",
    "method",
    "paid_or_joined_at",
    "bill_title",
    "pay_link",
    "contact_email",
    "contact_phone",
    "student_first_name",
    "student_last_name",
    "payer_first_name",
    "payer_last_name",
  ];
  const lines = [header.join(",")];
  const passes = await loadPassesForCampaign(campaignId);
  const studentIds = new Set(
    passes.filter((p) => p.pass_kind === "student").map((p) => p.payment_campaign_participant_id)
  );

  for (const part of participants ?? []) {
    const id = part.id as string;
    const billId = part.program_bill_id as string | null;
    const bill = billId ? billById.get(billId) : null;
    const tokenFromParticipant =
      Array.from(billById.values()).find((b) => b.participantId === id)
        ?.token ?? null;
    const token = bill?.token || tokenFromParticipant || null;
    const paid = paidByParticipant[id] ?? 0;
    const participantName = personNameFromParts({
      firstName: part.first_name as string | null,
      lastName: part.last_name as string | null,
      fullName: part.full_name as string,
    });
    lines.push(
      [
        "participant",
        escapeCsv(part.full_name as string),
        "",
        "",
        "",
        paid.toFixed(2),
        paid > 0
          ? "has_payments"
          : studentIds.has(id)
            ? "free_student_pass"
            : refundedParticipants.has(id)
              ? "refunded"
              : "awaiting_payment",
        "",
        part.created_at
          ? new Date(part.created_at as string).toISOString()
          : "",
        escapeCsv(bill?.title ?? ""),
        token ? `${appBase}/pay/${encodeURIComponent(token)}` : "",
        escapeCsv((part.email as string | null) ?? ""),
        escapeCsv((part.phone as string | null) ?? ""),
        escapeCsv(participantName.firstName),
        escapeCsv(participantName.lastName),
        "",
        "",
      ].join(",")
    );
  }

  for (const p of payments ?? []) {
    const bill = billById.get(p.bill_id as string);
    const studentName =
      ((p.student_name as string | null) || bill?.studentName || "") ?? "";
    const studentParts = personNameFromParts({
      firstName: (p.student_first_name as string | null) ?? null,
      lastName: (p.student_last_name as string | null) ?? null,
      fullName: studentName,
    });
    const payerParts = personNameFromParts({
      firstName: (p.payer_first_name as string | null) ?? null,
      lastName: (p.payer_last_name as string | null) ?? null,
      fullName: (p.payer_name as string | null) ?? "",
    });
    lines.push(
      [
        "payment",
        escapeCsv(studentName),
        escapeCsv((p.payer_name as string | null) ?? ""),
        escapeCsv((p.payer_email as string | null) ?? ""),
        escapeCsv((p.payer_phone as string | null) ?? ""),
        Number(p.amount || 0).toFixed(2),
        p.refunded_at ? "refunded" : "paid",
        escapeCsv((p.checkout_payment_method as string | null) ?? ""),
        p.created_at ? new Date(p.created_at as string).toISOString() : "",
        escapeCsv(bill?.title ?? ""),
        bill?.token
          ? `${appBase}/pay/${encodeURIComponent(bill.token)}`
          : "",
        "",
        "",
        escapeCsv(studentParts.firstName),
        escapeCsv(studentParts.lastName),
        escapeCsv(payerParts.firstName),
        escapeCsv(payerParts.lastName),
      ].join(",")
    );
  }

  // Single-payee / general bills that are not participant-linked.
  for (const b of bills ?? []) {
    if (b.payment_campaign_participant_id) continue;
    lines.push(
      [
        "single_payee_link",
        escapeCsv((b.student_name as string | null) ?? ""),
        escapeCsv((b.payer_name as string | null) ?? ""),
        "",
        "",
        "",
        escapeCsv(b.status as string),
        "",
        b.created_at ? new Date(b.created_at as string).toISOString() : "",
        escapeCsv(b.title as string),
        b.unique_link_token
          ? `${appBase}/pay/${encodeURIComponent(b.unique_link_token as string)}`
          : "",
        "",
        "",
        escapeCsv(
          personNameFromParts({
            firstName: b.student_first_name as string | null,
            lastName: b.student_last_name as string | null,
            fullName: (b.student_name as string | null) ?? "",
          }).firstName
        ),
        escapeCsv(
          personNameFromParts({
            firstName: b.student_first_name as string | null,
            lastName: b.student_last_name as string | null,
            fullName: (b.student_name as string | null) ?? "",
          }).lastName
        ),
        escapeCsv(
          personNameFromParts({
            firstName: b.payer_first_name as string | null,
            lastName: b.payer_last_name as string | null,
            fullName: (b.payer_name as string | null) ?? "",
          }).firstName
        ),
        escapeCsv(
          personNameFromParts({
            firstName: b.payer_first_name as string | null,
            lastName: b.payer_last_name as string | null,
            fullName: (b.payer_name as string | null) ?? "",
          }).lastName
        ),
      ].join(",")
    );
  }

  // Attendance rows for guests and student passes. Money stays on payment rows.
  for (const p of passes) {
    if (p.pass_kind === "double_main") continue;
    const guest = p.pass_kind === "double_guest";
    const detail = guest
      ? [
          `Guest of ${linkedPass(p, passes)?.holder_name ?? ""}`,
          p.guest_outside ? `Outside guest (${p.guest_school ?? ""})` : "",
          p.approval_status ?? "",
        ].filter(Boolean).join("; ")
      : "Free Student Pass";
    lines.push(
      [
        guest ? "double_ticket_guest" : "free_student_pass",
        escapeCsv(p.holder_name),
        "", "", "", "",
        p.status,
        "",
        new Date(p.issued_at).toISOString(),
        escapeCsv(detail),
        "", "", "",
        escapeCsv(personNameFromParts({ fullName: p.holder_name }).firstName),
        escapeCsv(personNameFromParts({ fullName: p.holder_name }).lastName),
        "",
        "",
      ].join(",")
    );
  }

  const safeTitle = String(campaign.title || "campaign").replace(/[^\w]+/g, "-");
  const csv = lines.join("\n");
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payment-campaign-${safeTitle}.csv"`,
    },
  });
}
