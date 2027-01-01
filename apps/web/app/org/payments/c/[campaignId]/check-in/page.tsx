import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  eventCheckInAllowed,
  formatTicketEventDate,
} from "@heart-and-hustle/shared";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import EventCheckInClient from "./check-in-client";

export default async function EventCheckInPage({
  params,
}: {
  params: { campaignId: string };
}) {
  const campaignId = params.campaignId;
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(
      `/coach/login?next=/org/payments/c/${encodeURIComponent(campaignId)}/check-in`
    );
  }

  let access;
  try {
    access = await requireEventCheckInAccess({
      userId: user.id,
      campaignId,
    });
  } catch {
    notFound();
  }

  const admin = createAdminClient();
  const { data: schedule } = await admin
    .from("payment_campaigns")
    .select("event_date")
    .eq("id", campaignId)
    .maybeSingle();
  const eventDate = (schedule?.event_date as string | null) ?? null;
  const checkInOpen = eventCheckInAllowed({ eventDate });
  const eventDateLabel = formatTicketEventDate({ eventDate });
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

  return (
    <div className="flex min-h-dvh flex-col bg-slate-950 text-white">
      <header className="shrink-0 border-b border-white/10 bg-slate-950">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">
              Door check-in
            </p>
            <h1 className="truncate text-lg font-bold">{access.campaignTitle}</h1>
            <p className="truncate text-xs text-slate-400">
              {access.programName} · {access.organizationName}
            </p>
          </div>
          <Link
            href={`/org/payments/c/${encodeURIComponent(campaignId)}`}
            className="text-sm text-amber-200 underline"
          >
            Event page
          </Link>
        </div>
      </header>
      <EventCheckInClient
        campaignId={campaignId}
        brand={BRAND.name}
        initialRemaining={issued ?? 0}
        initialAdmitted={admitted ?? 0}
        initialRecent={(recent.data ?? []) as Array<{
          id: string;
          result: string;
          holder_name: string | null;
          scanned_code: string;
          station_label: string | null;
          created_at: string;
        }>}
        earlyMessage={
          checkInOpen
            ? null
            : `Check-in opens on the event date${eventDateLabel ? `, ${eventDateLabel}` : ""}. Scanning before then will not admit anyone, and the ticket stays unused.`
        }
      />
    </div>
  );
}
