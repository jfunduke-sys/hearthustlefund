import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  isPaymentMembershipVisibleToParticipant,
  type PublicEventPass,
  type TicketEventInfo,
} from "@heart-and-hustle/shared";
import { isMissingPassSchema, loadApprovalMemos, loadPassesForBills, toPublicPass } from "@/lib/event-passes";
import { createAdminClient } from "@/lib/supabase/admin";
import { shortCache } from "@/lib/short-cache";
import { isEmailVerified } from "@/lib/email-verification";
import { getSiteUrl } from "@/lib/site-config";
import { ticketEventInfoFromRow } from "@/lib/ticket-event-info";

export const dynamic = "force-dynamic";

type MembershipDto = TicketEventInfo & {
  participantId: string;
  fullName: string;
  campaignId: string;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  amountDue: number;
  amountPaid: number;
  billStatus: string;
  paid: boolean;
  token: string | null;
  payUrl: string | null;
  qrUrl: string | null;
  billKind: string | null;
  /** Pay-link token. Event admit codes are issued separately after payment. */
  proofCode: string | null;
  campaignKind: string | null;
  admitCode: string | null;
  admitUrl: string | null;
  admitQrUrl: string | null;
  ticketStatus: string | null;
  complimentary: boolean;
  lightShowEnabled: boolean;
  lightShowJoinCode: string | null;
  lightShowUrl: string | null;
  /** Double ticket or Free Student passes. Paths are absolute URLs here. */
  passes?: PublicEventPass[];
};

/**
 * Mobile dashboard: payment-campaign memberships for the signed-in user.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  if (!bearer) {
    return NextResponse.json(
      { error: "Missing Authorization bearer token." },
      { status: 401 }
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return NextResponse.json(
      { error: "Server Supabase configuration is incomplete." },
      { status: 500 }
    );
  }

  const supabase = createClient(url, anon, {
    // Read fresh account details so a just-verified email counts right away.
    global: { headers: { Authorization: `Bearer ${bearer}` }, fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();
  if (userErr || !user) {
    return NextResponse.json(
      { error: "Invalid or expired session." },
      { status: 401 }
    );
  }

  const admin = createAdminClient();
  const email = user.email?.trim().toLowerCase() || null;
  // Records matched only by email wait until the owner proves the address is theirs.
  let pendingEmailMatches = 0;
  if (email) {
    const { data: unlinked } = await admin
      .from("payment_campaign_participants")
      .select("id, payment_campaign_id")
      .eq("email", email)
      .is("user_id", null);
    const verified = isEmailVerified(user);
    for (const row of unlinked ?? []) {
      const { data: clash } = await admin
        .from("payment_campaign_participants")
        .select("id")
        .eq("payment_campaign_id", row.payment_campaign_id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (clash) continue;
      if (!verified) {
        pendingEmailMatches++;
        continue;
      }
      await admin
        .from("payment_campaign_participants")
        .update({ user_id: user.id })
        .eq("id", row.id)
        .is("user_id", null);
    }
  }

  const participantSelect =
    "id, full_name, payment_campaign_id, payment_account_id, program_bill_id, complimentary";
  let { data: parts, error } = await admin
    .from("payment_campaign_participants")
    .select(participantSelect)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  if (error?.message?.includes("complimentary")) {
    const fallback = await admin
      .from("payment_campaign_participants")
      .select(
        "id, full_name, payment_campaign_id, payment_account_id, program_bill_id"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    parts = fallback.data as typeof parts;
    error = fallback.error;
  }

  if (error) {
    if (error.message.includes("user_id")) {
      return NextResponse.json({
        memberships: [] as MembershipDto[],
        migrationRequired: true,
      });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = parts ?? [];
  if (rows.length === 0) {
    return NextResponse.json({ memberships: [] as MembershipDto[], pendingEmailMatches });
  }

  const campaignIds = Array.from(
    new Set(rows.map((r) => r.payment_campaign_id as string))
  );
  const accountIds = Array.from(
    new Set(rows.map((r) => r.payment_account_id as string))
  );
  const billIds = rows
    .map((r) => r.program_bill_id as string | null)
    .filter((id): id is string => Boolean(id));

  // Start the independent reads together.
  const linesQuery = Promise.resolve(
    billIds.length
      ? admin.from("program_bill_lines").select("bill_id, quantity, unit_amount").in("bill_id", billIds)
      : { data: [] }
  );
  const paymentsQuery = Promise.resolve(
    admin
      .from("program_payments")
      .select("payment_campaign_participant_id, amount, bill_id, refunded_at")
      .in("payment_campaign_participant_id", rows.map((r) => r.id as string))
  );
  const ticketsQuery = Promise.resolve(
    billIds.length
      ? admin.from("event_tickets").select("program_bill_id, admit_code, status").in("program_bill_id", billIds)
      : { data: [], error: null }
  );
  const passesQuery = loadPassesForBills(billIds).then(async (found) => ({
    found,
    memos: await loadApprovalMemos(found),
  }));
  passesQuery.catch(() => undefined);
  const sharedKey = [...campaignIds].sort().join(",");

  const campaigns = await shortCache(`my-campaigns:${sharedKey}`, 5000, async () => {
    const campaignQuery = await admin
      .from("payment_campaigns")
      .select(
        "id, title, amount_due, kind, status, closed_at, end_date, event_date, event_start_time, event_finish_time, light_show_enabled, light_show_join_code"
      )
      .in("id", campaignIds);
    let campaigns: Array<Record<string, unknown>> | null = campaignQuery.data;
    if (campaignQuery.error && isMissingPassSchema(campaignQuery.error)) {
      const withoutLightShow = await admin
        .from("payment_campaigns")
        .select("id, title, amount_due, kind, status, closed_at, end_date, event_date")
        .in("id", campaignIds);
      campaigns = withoutLightShow.error?.message.includes("kind")
        ? (
            await admin
              .from("payment_campaigns")
              .select("id, title, amount_due")
              .in("id", campaignIds)
          ).data
        : withoutLightShow.data;
    }
    if (!campaigns) throw new Error("Could not load events.");
    return campaigns;
  }).catch(() => null);
  if (!campaigns) {
    return NextResponse.json({ error: "Could not load events. Try again." }, { status: 503 });
  }

  const [accounts, { data: bills }] = await Promise.all([
    shortCache(`my-accounts:${[...accountIds].sort().join(",")}`, 60000, async () => {
      const { data, error: acctErr } = await admin
        .from("payment_accounts")
        .select("id, organization_name, program_name")
        .in("id", accountIds);
      if (acctErr) throw new Error(acctErr.message);
      return data ?? [];
    }).catch(() => []),
    billIds.length
      ? admin
          .from("program_bills")
          .select("id, status, unique_link_token, kind, payment_campaign_participant_id")
          .in("id", billIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const campById = new Map(
    (campaigns ?? []).map((c) => [String(c.id), c] as const)
  );
  const acctById = new Map(
    (accounts ?? []).map((a) => [a.id as string, a] as const)
  );
  const billById = new Map(
    (bills ?? []).map((b) => [b.id as string, b] as const)
  );
  const lineTotalByBill = new Map<string, number>();
  if (billIds.length) {
    const { data: lines } = await linesQuery;
    for (const line of lines ?? []) {
      const billId = line.bill_id as string;
      lineTotalByBill.set(
        billId,
        (lineTotalByBill.get(billId) ?? 0) +
          Number(line.quantity) * Number(line.unit_amount)
      );
    }
  }

  // Paid totals from program_payments when present.
  const participantIds = rows.map((r) => r.id as string);
  const paymentsFull = await paymentsQuery;

  const paidByParticipant = new Map<string, number>();
  const addPaid = (
    rows: Array<{
      payment_campaign_participant_id: string | null;
      amount: number;
      refunded_at?: string | null;
    }>
  ) => {
    for (const p of rows) {
      if (p.refunded_at) continue;
      const pid = p.payment_campaign_participant_id;
      if (!pid) continue;
      paidByParticipant.set(pid, (paidByParticipant.get(pid) ?? 0) + (Number(p.amount) || 0));
    }
  };

  if (paymentsFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select("payment_campaign_participant_id, amount, bill_id")
      .in("payment_campaign_participant_id", participantIds);
    addPaid((basic.data ?? []) as Array<{
      payment_campaign_participant_id: string | null;
      amount: number;
    }>);
  } else {
    addPaid((paymentsFull.data ?? []) as Array<{
      payment_campaign_participant_id: string | null;
      amount: number;
      refunded_at?: string | null;
    }>);
  }

  const site = getSiteUrl().replace(/\/$/, "");
  const ticketByBill = new Map<
    string,
    { admit_code: string; status: string }
  >();
  if (billIds.length) {
    const tickets = await ticketsQuery;
    if (!tickets.error) {
      for (const t of tickets.data ?? []) {
        ticketByBill.set(t.program_bill_id as string, {
          admit_code: t.admit_code as string,
          status: t.status as string,
        });
      }
    }
  }
  const { found: specialPasses, memos: approvalMemos } = await passesQuery;
  const absolute = (path: string | null) => (path ? `${site}${path}` : null);
  const memberships: MembershipDto[] = [];

  for (const row of rows) {
    const camp = campById.get(row.payment_campaign_id as string);
    const acct = acctById.get(row.payment_account_id as string);
    let bill = row.program_bill_id
      ? billById.get(row.program_bill_id as string)
      : undefined;

    if (!bill) {
      const { data: fallbackBill } = await admin
        .from("program_bills")
        .select("id, status, unique_link_token, kind")
        .eq("payment_campaign_participant_id", row.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      bill = fallbackBill ?? undefined;
    }

    const billIdForAmount =
      (bill?.id as string | undefined) ??
      (row.program_bill_id as string | null);
    const lineTotal = billIdForAmount
      ? lineTotalByBill.get(billIdForAmount)
      : undefined;
    const complimentary = Boolean(
      (row as { complimentary?: boolean | null }).complimentary
    );
    const amountDue =
      complimentary || lineTotal === 0
        ? 0
        : lineTotal != null && Number.isFinite(lineTotal)
          ? lineTotal
          : Number(camp?.amount_due) || 0;
    const amountPaid = paidByParticipant.get(row.id as string) ?? 0;
    const status = String(bill?.status ?? "open");
    const paid =
      status === "paid" ||
      (amountDue > 0 && amountPaid + 0.001 >= amountDue);
    const token = (bill?.unique_link_token as string | undefined) ?? null;
    const payUrl = token ? `${site}/pay/${token}` : null;
    const qrUrl = payUrl
      ? `${site}/api/qr?url=${encodeURIComponent(payUrl)}`
      : null;
    const billId = (bill?.id as string | undefined) ?? (row.program_bill_id as string | null);
    const ticket = billId ? ticketByBill.get(billId) : undefined;
    const admitCode = ticket?.admit_code ?? null;
    const admitUrl = admitCode
      ? `${site}/admit/${encodeURIComponent(admitCode)}`
      : null;
    const admitQrUrl = admitUrl
      ? `${site}/api/qr?url=${encodeURIComponent(admitUrl)}`
      : null;
    const campaignKind =
      ((camp as { kind?: string | null } | undefined)?.kind as
        | string
        | undefined) ?? "payment";
    if (
      camp &&
      !isPaymentMembershipVisibleToParticipant({
        status: (camp.status as string | null) ?? "open",
        kind: campaignKind,
        closedAt: (camp.closed_at as string | null) ?? null,
        endDate: (camp.end_date as string | null) ?? null,
        eventDate: (camp.event_date as string | null) ?? null,
        eventStartTime: (camp.event_start_time as string | null) ?? null,
        eventFinishTime: (camp.event_finish_time as string | null) ?? null,
      })
    ) {
      continue;
    }
    const lightShowJoinCodeRaw = (
      camp as { light_show_join_code?: string | null } | undefined
    )?.light_show_join_code;
    const eventInfo: TicketEventInfo =
      campaignKind === "event" || bill?.kind === "event_ticket"
        ? ticketEventInfoFromRow(camp)
        : { eventDate: null, eventDateLabel: null, eventEnded: false };
    const lightShowEnabled =
      campaignKind === "event" &&
      !eventInfo.eventEnded &&
      (camp as { light_show_enabled?: boolean | null } | undefined)
        ?.light_show_enabled === true &&
      Boolean(lightShowJoinCodeRaw);
    const lightShowJoinCode = lightShowEnabled
      ? String(lightShowJoinCodeRaw)
      : null;
    const lightShowUrl = lightShowJoinCode
      ? `${site}/show/${encodeURIComponent(lightShowJoinCode)}`
      : null;

    memberships.push({
      ...eventInfo,
      participantId: row.id as string,
      fullName: (row.full_name as string) || "Participant",
      campaignId: row.payment_campaign_id as string,
      campaignTitle: (camp?.title as string) || "Payment campaign",
      organizationName: (acct?.organization_name as string) || "Organization",
      programName: (acct?.program_name as string) || "",
      amountDue,
      amountPaid,
      billStatus: status,
      paid: Boolean(paid || status === "paid"),
      token,
      payUrl,
      qrUrl,
      billKind: (bill?.kind as string | undefined) ?? "team_dues",
      proofCode: admitCode ?? token,
      campaignKind,
      admitCode,
      admitUrl,
      admitQrUrl,
      ticketStatus: ticket?.status ?? null,
      complimentary,
      lightShowEnabled,
      lightShowJoinCode,
      lightShowUrl,
    });

    const rows = billId ? specialPasses.filter((p) => p.program_bill_id === billId) : [];
    if (rows.length) {
      const passes = rows.map((row) => {
        const p = toPublicPass(row, rows, lightShowEnabled, eventInfo.eventEnded ? null : approvalMemos.get(row.payment_campaign_id));
        return {
          ...p,
          passPath: `${site}${p.passPath}`,
          qrSrc: absolute(p.qrSrc),
          lightShowPath: absolute(p.lightShowPath),
        };
      });
      const main = passes[0]!;
      const dto = memberships[memberships.length - 1]!;
      Object.assign(dto, {
        passes,
        fullName: main.holderName,
        admitCode: main.admitCode,
        admitUrl: main.passPath,
        admitQrUrl: main.qrSrc,
        ticketStatus: main.status,
        proofCode: main.admitCode ?? token,
        lightShowEnabled: Boolean(main.lightShowPath),
        lightShowJoinCode: main.lightShowPath ? main.lightShowPath.split("/show/")[1] : null,
        lightShowUrl: main.lightShowPath,
      });
    }
  }

  return NextResponse.json({ memberships, pendingEmailMatches });
}
