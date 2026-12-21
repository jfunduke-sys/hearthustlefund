"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { AppStoreLinks } from "@/components/app-store-links";

export default function PayLinkShareClient({
  payUrl,
  studentName,
  amountDue,
  campaignTitle,
  organizationName,
  programName,
  printHref,
  admitUrl = null,
  lightShowHref = null,
  admitCode = null,
  ticketStatus = null,
  isEventTicket = false,
  payHref = null,
}: {
  payUrl: string;
  studentName: string;
  amountDue: number;
  campaignTitle: string;
  organizationName: string;
  programName: string | null;
  printHref: string;
  admitUrl?: string | null;
  lightShowHref?: string | null;
  admitCode?: string | null;
  ticketStatus?: string | null;
  isEventTicket?: boolean;
  payHref?: string | null;
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedQr, setCopiedQr] = useState(false);
  const [copyErr, setCopyErr] = useState<string | null>(null);

  const showAdmit = Boolean(admitUrl && admitCode);
  const unpaidEvent = isEventTicket && !showAdmit;
  const qrSrc = useMemo(() => {
    const target = showAdmit && admitUrl ? admitUrl : payUrl;
    return target ? `/api/qr?url=${encodeURIComponent(target)}` : "";
  }, [admitUrl, payUrl, showAdmit]);

  async function copyLink() {
    setCopyErr(null);
    try {
      await navigator.clipboard.writeText(payUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopyErr("Could not copy. Select the link and copy manually.");
    }
  }

  async function copyQrImage() {
    setCopyErr(null);
    if (!qrSrc) return;
    try {
      const res = await fetch(qrSrc);
      if (!res.ok) throw new Error("QR fetch failed");
      const blob = await res.blob();
      if (
        typeof ClipboardItem !== "undefined" &&
        navigator.clipboard?.write
      ) {
        await navigator.clipboard.write([
          new ClipboardItem({ [blob.type || "image/png"]: blob }),
        ]);
        setCopiedQr(true);
        setTimeout(() => setCopiedQr(false), 2000);
        return;
      }
      throw new Error("Clipboard images not supported");
    } catch {
      // Fallback: download PNG so they can still share the QR.
      try {
        const a = document.createElement("a");
        a.href = qrSrc;
        a.download = "payment-qr.png";
        a.click();
        setCopiedQr(true);
        setTimeout(() => setCopiedQr(false), 2000);
      } catch {
        setCopyErr("Could not copy QR. Use Download PNG instead.");
      }
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-4">
          <Link href="/" className="text-sm text-hh-primary">
            ← {BRAND.name}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-5 px-4 py-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          {showAdmit
            ? "Your event ticket"
            : unpaidEvent
              ? "Ticket not paid yet"
              : "Your personal pay link"}
        </p>
        <h1 className="text-2xl font-extrabold text-hh-dark">
          {showAdmit
            ? "Show this admit code at the door"
            : unpaidEvent
              ? "Pay to receive the admit code"
              : "Send this to your parent or payer"}
        </h1>
        <p className="text-slate-600">
          {studentName}
          {campaignTitle ? ` · ${campaignTitle}` : ""}
        </p>
        <p className="text-sm text-slate-600">
          {programName ? `${programName} · ` : ""}
          {organizationName}
        </p>
        <p className="text-lg font-semibold tabular-nums text-hh-dark">
          {amountDue === 0 ? "Free ticket" : `Amount due: $${amountDue.toFixed(2)}`}
        </p>
        <p className="text-sm text-slate-600">
          {showAdmit
            ? "This admit code works once. Door staff can scan the QR with a camera or barcode scanner."
            : unpaidEvent
              ? "Joining did not complete this ticket. Pay now, or send this payment link to a parent. The admit code is issued after payment."
              : "Do not pay here yourself unless you are the payer. Copy the link or share the QR so someone else can open the payment page."}
        </p>
        {unpaidEvent && payHref ? (
          <Link
            href={payHref}
            className="inline-flex w-full items-center justify-center rounded-md bg-hh-primary px-4 py-2 text-sm font-medium text-white hover:bg-hh-primary/90"
          >
            Pay for this ticket
          </Link>
        ) : null}
        {showAdmit ? (
          <section className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 text-center">
            <p className="text-sm font-semibold text-emerald-900">Admit code</p>
            <p className="font-mono text-3xl font-bold tracking-wider text-hh-dark">
              {admitCode}
            </p>
            {ticketStatus === "checked_in" ? (
              <p className="text-sm text-amber-800">This ticket has already been used.</p>
            ) : ticketStatus === "void" ? (
              <p className="text-sm text-red-700">This ticket is no longer valid.</p>
            ) : (
              <p className="text-sm text-emerald-800">Ready to scan.</p>
            )}
            {admitUrl ? (
              <a href={admitUrl} className="text-sm text-hh-primary underline">
                Open ticket page
              </a>
            ) : null}
            {lightShowHref ? (
              <div className="space-y-1">
                <p className="text-sm text-slate-600">
                  Save this ticket on your phone. Join once and keep the
                  flashlight page open.
                </p>
                <a
                  href={lightShowHref}
                  className="text-sm font-semibold text-hh-primary underline"
                >
                  Join the flashlight show
                </a>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="space-y-3 rounded-xl border bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {unpaidEvent ? "Parent payment link" : "Payment link"}
          </h2>
          <p className="break-all rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-hh-dark">
            {payUrl}
          </p>
          <Button
            type="button"
            className="w-full bg-hh-primary text-white"
            onClick={() => void copyLink()}
          >
            {copiedLink ? "Copied Link" : "Copy Link"}
          </Button>
        </section>

        <section className="space-y-3 rounded-xl border bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            QR code
          </h2>
          <p className="text-sm text-slate-600">
            {showAdmit
              ? "Door staff scan this QR to check in the ticket."
              : unpaidEvent
                ? "A parent can scan this to open the ticket payment page. This is not an admit code."
                : "Someone can scan this to open the same payment page."}
          </p>
          {qrSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrSrc}
              alt="QR code for personal payment link"
              width={200}
              height={200}
              className="mx-auto rounded-lg border border-slate-200 bg-white"
            />
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => void copyQrImage()}
            >
              {copiedQr ? "Copied / Saved QR" : "Copy QR"}
            </Button>
            <a
              href={qrSrc}
              download="payment-qr.png"
              className="inline-flex flex-1 items-center justify-center rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-hh-dark hover:bg-slate-50"
            >
              Download PNG
            </a>
          </div>
          <a
            href={printHref}
            target="_blank"
            rel="noreferrer"
            className="block text-center text-sm text-hh-primary underline"
          >
            Print Flyer
          </a>
        </section>

        {copyErr ? (
          <p className="text-sm text-red-600" role="alert">
            {copyErr}
          </p>
        ) : null}

        <AppStoreLinks
          description={
            isEventTicket
              ? "Download the app to keep this ticket and event details in one place."
              : "Download the app to keep this payment with your tickets, events, and fundraising."
          }
        />

        <p className="text-center text-xs text-slate-500">
          Powered by {BRAND.name}
        </p>
      </main>
    </div>
  );
}
