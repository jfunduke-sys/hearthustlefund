"use client";

import { useCallback, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION,
  FundraisingServicesAgreementBody,
} from "@/lib/fundraising-services-agreement-document";
import {
  PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION,
  PaymentCollectionAgreementBody,
} from "@/lib/payment-collection-agreement-document";

const pfrReg =
  (process.env.NEXT_PUBLIC_IL_PFR_REGISTRATION_NUMBER ?? "").trim() ||
  "[YOUR NUMBER]";

function AgreementCopyPrint({
  printRef,
}: {
  printRef: RefObject<HTMLDivElement>;
}) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "ok" | "err">("idle");

  const runCopy = useCallback(() => {
    const el = printRef.current;
    if (!el) return;
    const t = el.innerText.replace(/\n\n\n+/g, "\n\n").trim();
    if (!t) return;
    void navigator.clipboard
      .writeText(t)
      .then(() => {
        setCopyStatus("ok");
        setTimeout(() => setCopyStatus("idle"), 2000);
      })
      .catch(() => {
        setCopyStatus("err");
        setTimeout(() => setCopyStatus("idle"), 2000);
      });
  }, [printRef]);

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button type="button" variant="default" onClick={() => window.print()}>
        Print
      </Button>
      <Button type="button" variant="secondary" onClick={runCopy}>
        {copyStatus === "ok"
          ? "Copied"
          : copyStatus === "err"
            ? "Copy failed"
            : "Copy text"}
      </Button>
    </div>
  );
}

export function FundraisingServicesAgreementAdminPanel() {
  const fundraiserRef = useRef<HTMLDivElement>(null);
  const organizationRef = useRef<HTMLDivElement>(null);

  return (
    <div className="space-y-6">
      <Card className="print:hidden">
        <CardHeader>
          <CardTitle>Program Agreement</CardTitle>
          <p className="text-sm text-slate-600">
            Current Fundraiser Agreement and Organization Agreement. Use print,
            copy, or print-to-PDF. Signed campaign copies stay on each fundraiser
            request.
          </p>
          <div className="flex flex-wrap gap-2 text-sm">
            <a href="#fundraiser-agreement" className="text-hh-primary underline">
              Fundraiser Agreement
            </a>
            <a
              href="#organization-agreement"
              className="text-hh-primary underline"
            >
              Organization Agreement
            </a>
          </div>
        </CardHeader>
      </Card>

      <Card id="fundraiser-agreement">
        <CardHeader className="print:hidden">
          <CardTitle>Fundraiser Agreement</CardTitle>
          <p className="text-sm text-slate-600">
            Same text as the public{" "}
            <strong>Fundraiser Agreement</strong> page. Each fundraiser still
            needs the organizer&apos;s e-signature.
          </p>
          <p className="text-xs text-slate-500">
            Document version:{" "}
            <span className="font-mono">
              {FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION}
            </span>{" "}
            · PFR # from{" "}
            <code className="rounded bg-slate-100 px-1">
              NEXT_PUBLIC_IL_PFR_REGISTRATION_NUMBER
            </code>
          </p>
          <AgreementCopyPrint printRef={fundraiserRef} />
        </CardHeader>
        <CardContent>
          <div
            ref={fundraiserRef}
            className="rounded-lg border border-slate-200 bg-white p-4 text-slate-800 shadow-sm print:mx-0 print:max-w-none print:border-0 print:p-0 print:shadow-none sm:p-6"
          >
            <h2 className="text-xl font-bold text-hh-dark print:text-center">
              HEART AND HUSTLE FUNDRAISING LLC
            </h2>
            <h3 className="mt-2 text-lg font-bold text-hh-dark print:text-center">
              FUNDRAISING SERVICES AGREEMENT
            </h3>
            <p className="mt-1 text-sm text-slate-500 print:text-center">
              Internal copy — {FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION} —{" "}
              {new Date().toLocaleDateString("en-US", { timeZone: "UTC" })} (UTC)
            </p>
            <FundraisingServicesAgreementBody pfrReg={pfrReg} />
          </div>
        </CardContent>
      </Card>

      <Card id="organization-agreement">
        <CardHeader className="print:hidden">
          <CardTitle>Organization Agreement</CardTitle>
          <p className="text-sm text-slate-600">
            Current agreement for Organization Accounts, payment campaigns, and
            events. This is not a fundraising agreement.
          </p>
          <p className="text-xs text-slate-500">
            Document version:{" "}
            <span className="font-mono">
              {PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION}
            </span>
          </p>
          <AgreementCopyPrint printRef={organizationRef} />
        </CardHeader>
        <CardContent>
          <div
            ref={organizationRef}
            className="rounded-lg border border-slate-200 bg-white p-4 text-slate-800 shadow-sm print:mx-0 print:max-w-none print:border-0 print:p-0 print:shadow-none sm:p-6"
          >
            <h2 className="text-xl font-bold text-hh-dark print:text-center">
              HEART AND HUSTLE FUNDRAISING LLC
            </h2>
            <h3 className="mt-2 text-lg font-bold text-hh-dark print:text-center">
              ORGANIZATION AGREEMENT
            </h3>
            <p className="mt-1 text-sm text-slate-500 print:text-center">
              Internal copy — {PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION} —{" "}
              {new Date().toLocaleDateString("en-US", { timeZone: "UTC" })} (UTC)
            </p>
            <div className="mt-6">
              <PaymentCollectionAgreementBody />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
