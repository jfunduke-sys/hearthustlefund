import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eventPassPath, parseAdmitScanPayload } from "@heart-and-hustle/shared";
import { loadPassBy } from "@/lib/event-passes";
import { BRAND } from "@/lib/brand";
import { loadEventTicketByAdmitCode } from "@/lib/event-tickets";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";
import TicketLive from "./ticket-live";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Event ticket",
    robots: { index: false, follow: false },
  };
}

export default async function AdmitTicketPage({
  params,
}: {
  params: { code: string };
}) {
  const code = parseAdmitScanPayload(params.code);
  if (!code) notFound();
  const ticket = await loadEventTicketByAdmitCode(code);
  if (!ticket) notFound();
  const pass = await loadPassBy("id", ticket.id);
  if (pass) redirect(eventPassPath(pass.pass_token));

  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.hearthustlefund.com";
  const admitUrl = `${base}/admit/${encodeURIComponent(ticket.admitCode)}`;
  const qrSrc = `/api/qr?url=${encodeURIComponent(admitUrl)}`;
  const lightShow = await publicLightShowStateForCampaign(ticket.campaignId);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-4">
          <Link href="/" className="text-sm text-hh-primary">
            ← {BRAND.name}
          </Link>
        </div>
      </header>
      <TicketLive
        admitCode={ticket.admitCode}
        qrSrc={qrSrc}
        initial={{
          status: ticket.status,
          holderName: ticket.holderName,
          campaignTitle: ticket.campaignTitle,
          organizationName: ticket.organizationName,
          lightShowEnabled: lightShow?.enabled === true,
          lightShowJoinCode:
            lightShow?.enabled === true ? lightShow.joinCode : null,
        }}
      />
    </div>
  );
}
