import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import { checkInEventTicket } from "@/lib/event-tickets";
import { linkedPass, loadPassesForCampaign, passDetails } from "@/lib/event-passes";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to check in tickets." }, { status: 401 });
  }

  let body: { campaignId?: string; code?: string; stationLabel?: string; confirmStudentId?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const campaignId = String(body.campaignId ?? "").trim();
  const code = String(body.code ?? "").trim();
  if (!campaignId || !code) {
    return NextResponse.json(
      { error: "Scan or enter an admit code." },
      { status: 400 }
    );
  }

  try {
    await requireEventCheckInAccess({ userId: user.id, campaignId });
    const result = await checkInEventTicket({
      campaignId,
      rawCode: code,
      scannerUserId: user.id,
      stationLabel: body.stationLabel ?? null,
      confirmStudentId: body.confirmStudentId === true,
    });

    const admin = createAdminClient();
    const [{ count: issued }, { count: admitted }] = await Promise.all([
      admin
        .from("event_tickets")
        .select("id", { count: "exact", head: true })
        .eq("payment_campaign_id", campaignId)
        .eq("status", "issued"),
      admin
        .from("event_tickets")
        .select("id", { count: "exact", head: true })
        .eq("payment_campaign_id", campaignId)
        .eq("status", "checked_in"),
    ]);

    return NextResponse.json({
      ...result,
      remaining: issued ?? 0,
      admittedCount: admitted ?? 0,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Could not check in this ticket.";
    const status = message.includes("access") || message.includes("Sign in") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to check in tickets." }, { status: 401 });
  }

  const url = new URL(request.url);
  const campaignId = url.searchParams.get("campaignId")?.trim() ?? "";
  const lookup = url.searchParams.get("q")?.trim() ?? "";
  if (!campaignId) {
    return NextResponse.json({ error: "Missing event." }, { status: 400 });
  }

  try {
    await requireEventCheckInAccess({ userId: user.id, campaignId });
    const admin = createAdminClient();
    if (lookup) {
      const like = `%${lookup.replace(/[%_,]/g, "")}%`;
      const { data: tickets } = await admin
        .from("event_tickets")
        .select(
          "id, holder_name, admit_code, status, payment_campaign_participant_id"
        )
        .eq("payment_campaign_id", campaignId)
        .neq("status", "void")
        .ilike("holder_name", like)
        .limit(12);
      const { data: parts } = await admin
        .from("payment_campaign_participants")
        .select("id, full_name, email")
        .eq("payment_campaign_id", campaignId)
        .or(`full_name.ilike.${like},email.ilike.${like}`)
        .limit(12);
      // Receipt emails entered at checkout live on the payment.
      const { data: payers } = await admin
        .from("program_payments")
        .select("payment_campaign_participant_id, payer_email")
        .eq("payment_campaign_id", campaignId)
        .is("refunded_at", null)
        .ilike("payer_email", like)
        .limit(12);
      const partIds = Array.from(
        new Set([
          ...(parts ?? []).map((p) => p.id as string),
          ...(payers ?? [])
            .map((p) => p.payment_campaign_participant_id as string | null)
            .filter((id): id is string => Boolean(id)),
        ])
      );
      const { data: partTickets } = partIds.length
        ? await admin
            .from("event_tickets")
            .select(
              "id, holder_name, admit_code, status, payment_campaign_participant_id"
            )
            .eq("payment_campaign_id", campaignId)
            .neq("status", "void")
            .in("payment_campaign_participant_id", partIds)
        : { data: [] };
      const emailByPart = new Map(
        (parts ?? []).map((p) => [p.id as string, (p.email as string | null) ?? null])
      );
      for (const p of payers ?? []) {
        if (p.payment_campaign_participant_id && p.payer_email) {
          emailByPart.set(p.payment_campaign_participant_id as string, p.payer_email as string);
        }
      }
      const merged = new Map<string, {
        id: string;
        holderName: string;
        admitCode: string;
        status: string;
        email: string | null;
      }>();
      for (const row of [...(tickets ?? []), ...(partTickets ?? [])]) {
        merged.set(row.id as string, {
          id: row.id as string,
          holderName: (row.holder_name as string) || "Guest",
          admitCode: row.admit_code as string,
          status: row.status as string,
          email:
            emailByPart.get(row.payment_campaign_participant_id as string) ?? null,
        });
      }
      const matches = Array.from(merged.values()).slice(0, 12);
      const passes = matches.length ? await loadPassesForCampaign(campaignId) : [];
      if (!passes.length) return NextResponse.json({ matches });

      // Searching either name on a double ticket finds both people.
      const out: Array<(typeof matches)[number] & { pass?: ReturnType<typeof passDetails> }> = [];
      const seen = new Set<string>();
      const add = (m: (typeof matches)[number]) => {
        if (seen.has(m.id)) return;
        seen.add(m.id);
        const row = passes.find((p) => p.id === m.id);
        out.push(row ? { ...m, pass: passDetails(row, passes) } : m);
        const other = row ? linkedPass(row, passes) : null;
        if (other && other.status !== "void" && !seen.has(other.id)) {
          add(
            merged.get(other.id) ?? {
              id: other.id,
              holderName: other.holder_name,
              admitCode: other.admit_code,
              status: other.status,
              email: m.email,
            }
          );
        }
      };
      matches.forEach(add);
      return NextResponse.json({ matches: out });
    }
    const [{ count: issued }, { count: admitted }, recent] = await Promise.all([
      admin
        .from("event_tickets")
        .select("id", { count: "exact", head: true })
        .eq("payment_campaign_id", campaignId)
        .eq("status", "issued"),
      admin
        .from("event_tickets")
        .select("id", { count: "exact", head: true })
        .eq("payment_campaign_id", campaignId)
        .eq("status", "checked_in"),
      admin
        .from("event_checkins")
        .select("id, result, holder_name, scanned_code, station_label, created_at")
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

    return NextResponse.json({
      remaining: issued ?? 0,
      admittedCount: admitted ?? 0,
      recent: recent.data ?? [],
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Could not load check-in.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
