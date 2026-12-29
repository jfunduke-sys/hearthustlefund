import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppStoreLinks } from "@/components/app-store-links";
import { EventPassCards } from "@/components/event-pass-cards";
import { EventPassShell } from "@/components/event-pass-shell";
import { loadPassBy, loadPublicPassesByToken } from "@/lib/event-passes";
import { createAdminClient } from "@/lib/supabase/admin";
import { saveTicketPrompt } from "@/components/save-ticket-prompt";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Event ticket",
  robots: { index: false, follow: false },
};

export default async function EventPassPage({ params }: { params: { token: string } }) {
  const group = await loadPublicPassesByToken(params.token);
  if (!group) notFound();
  // Only the buyer's own link can save the purchase. Guest links cannot.
  let accountPrompt = null;
  if (!group.eventEnded && group.passes[0]?.kind === "double_main" && group.passes[0].status !== "void") {
    const main = await loadPassBy("pass_token", params.token);
    const { data: bill } = main
      ? await createAdminClient().from("program_bills").select("unique_link_token").eq("id", main.program_bill_id).maybeSingle()
      : { data: null };
    accountPrompt = await saveTicketPrompt(bill?.unique_link_token as string | undefined);
  }
  return (
    <EventPassShell>
      <div className="space-y-2 text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          {group.eventEnded ? "Event ended" : group.passes.length > 1 ? "Your passes — each person checks in separately" : "Event ticket"}
        </p>
        <h1 className="text-2xl font-extrabold text-hh-dark">{group.campaignTitle}</h1>
        <p className="text-slate-600">{group.organizationName}</p>
        {group.eventDateLabel ? <p className="font-medium text-slate-700">{group.eventDateLabel}</p> : null}
      </div>
      <EventPassCards initial={group} />
      {accountPrompt}
      <AppStoreLinks description="Download the app to keep this ticket with your events, payments, and fundraising in one place." />
    </EventPassShell>
  );
}
