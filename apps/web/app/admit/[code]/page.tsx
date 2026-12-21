import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  formatAdmitCodeDisplay,
  parseAdmitScanPayload,
} from "@heart-and-hustle/shared";
import { BRAND } from "@/lib/brand";
import { AppStoreLinks } from "@/components/app-store-links";
import { loadEventTicketByAdmitCode } from "@/lib/event-tickets";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";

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

  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.hearthustlefund.com";
  const admitUrl = `${base}/admit/${encodeURIComponent(ticket.admitCode)}`;
  const qrSrc = `/api/qr?url=${encodeURIComponent(admitUrl)}`;
  const used = ticket.status === "checked_in";
  const voided = ticket.status === "void";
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
      <main className="mx-auto max-w-lg space-y-5 px-4 py-8 text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          Event ticket — show this at the door
        </p>
        <h1 className="text-2xl font-extrabold text-hh-dark">{ticket.campaignTitle}</h1>
        <p className="text-slate-600">{ticket.organizationName}</p>
        <p className="text-lg font-semibold text-hh-dark">{ticket.holderName}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={qrSrc}
          alt="Admit QR code"
          className="mx-auto h-56 w-56 rounded-xl border bg-white p-3"
        />
        <p className="font-mono text-2xl font-bold tracking-wider text-hh-dark">
          {formatAdmitCodeDisplay(ticket.admitCode)}
        </p>
        <p
          className={`rounded-lg px-4 py-3 text-sm font-semibold ${
            voided
              ? "bg-red-50 text-red-800"
              : used
                ? "bg-amber-50 text-amber-900"
                : "bg-emerald-50 text-emerald-800"
          }`}
        >
          {voided
            ? "This ticket is no longer valid."
            : used
              ? "This ticket has already been used."
              : "Ready to scan. This code works once."}
        </p>
        <p className="text-xs text-slate-500">
          Door staff will scan this code with a camera or barcode scanner.
        </p>
        {lightShow?.enabled ? (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-600">
              Save this ticket on your phone. Join the flashlight show once and
              keep that page open for every sequence.
            </p>
            <Link
              href={`/show/${encodeURIComponent(lightShow.joinCode)}`}
              className="inline-block text-sm font-semibold text-hh-primary underline"
            >
              Join the flashlight show
            </Link>
          </div>
        ) : null}
        <AppStoreLinks description="Download the app to keep this ticket with your events, payments, and fundraising in one place." />
      </main>
    </div>
  );
}
