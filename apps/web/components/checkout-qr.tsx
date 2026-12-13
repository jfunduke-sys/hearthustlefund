"use client";

import { useMemo } from "react";

export function CheckoutQrBlock({
  pageUrl,
  title,
  printHref,
}: {
  pageUrl: string;
  title: string;
  printHref: string;
}) {
  const qrSrc = useMemo(() => {
    if (!pageUrl) return "";
    return `/api/qr?url=${encodeURIComponent(pageUrl)}`;
  }, [pageUrl]);

  if (!pageUrl) return null;

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        QR code
      </h2>
      <p className="mt-1 text-sm text-slate-600">{title}</p>
      <div className="mt-3 flex flex-wrap items-start gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={qrSrc}
          alt="QR code for this payment page"
          width={160}
          height={160}
          className="rounded-lg border border-slate-200 bg-white"
        />
        <div className="flex flex-col gap-2 text-sm">
          <a
            href={qrSrc}
            download="heart-and-hustle-qr.png"
            className="font-medium text-hh-primary underline-offset-2 hover:underline"
          >
            Download PNG
          </a>
          <a
            href={printHref}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-hh-primary underline-offset-2 hover:underline"
          >
            Print flyer (PDF via Print)
          </a>
          <p className="max-w-xs text-xs text-slate-500 break-all">{pageUrl}</p>
        </div>
      </div>
    </section>
  );
}
