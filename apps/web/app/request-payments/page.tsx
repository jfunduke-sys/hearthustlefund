"use client";

import { useState } from "react";
import Link from "next/link";
import { submitPaymentCollectionRequest } from "@/app/actions/request-payments";
import {
  PAYMENT_COLLECTION_AGREEMENT_ESIGN_CONSENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING,
} from "@heart-and-hustle/shared";
import { PaymentCollectionAgreementBody } from "@/lib/payment-collection-agreement-document";
import { MarketingSiteHeader } from "@/components/marketing-site-header";
import { MarketingFooter } from "@/components/marketing-footer";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";

export default function RequestPaymentsPage() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [esign, setEsign] = useState(false);
  const [taxOk, setTaxOk] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!esign) {
      setError("Check the electronic signature box.");
      return;
    }
    const fd = new FormData(e.currentTarget);
    setLoading(true);
    const res = await submitPaymentCollectionRequest({
      organization_name: String(fd.get("organization_name") || ""),
      school_district: String(fd.get("school_district") || ""),
      school_street: String(fd.get("school_street") || ""),
      school_city: String(fd.get("school_city") || ""),
      school_state: String(fd.get("school_state") || ""),
      school_zip: String(fd.get("school_zip") || ""),
      program_name: String(fd.get("program_name") || ""),
      admin_first_name: String(fd.get("admin_first_name") || ""),
      admin_last_name: String(fd.get("admin_last_name") || ""),
      admin_email: String(fd.get("admin_email") || ""),
      admin_phone: String(fd.get("admin_phone") || ""),
      notes: String(fd.get("notes") || "") || null,
      signer_name: String(fd.get("signer_name") || ""),
      signer_title: String(fd.get("signer_title") || ""),
      sales_tax_org_acknowledged: taxOk,
      request_source: "payment_collection",
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setDone(true);
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <MarketingSiteHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          Payment collection — not fundraising
        </p>
        <h1 className="mt-2 text-3xl font-extrabold text-hh-dark">
          Collect payments
        </h1>
        <p className="mt-2 text-slate-600">
          Individual request for invoices, dues, and payment campaigns. You sign
          the Payment Collection Services Agreement here. After Heart &amp;
          Hustle approves, the contact email receives a PP- setup code and
          becomes the account admin.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Registering the whole school instead?{" "}
          <Link
            href="/register-organization"
            className="text-hh-primary underline"
          >
            Register my organization
          </Link>
          {" · "}
          Need a fundraiser?{" "}
          <Link href="/request-fundraiser" className="text-hh-primary underline">
            Request a fundraiser
          </Link>
        </p>

        {done ? (
          <p className="mt-8 rounded-xl border bg-white p-6 text-sm text-slate-700">
            Request received. Heart &amp; Hustle will review and email a
            payment-collection setup code to the contact you listed.
          </p>
        ) : (
          <form className="mt-8 space-y-4" onSubmit={(e) => void onSubmit(e)}>
            <div>
              <Label>School / organization name</Label>
              <Input className="mt-1" name="organization_name" required />
            </div>
            <div>
              <Label>District or legal entity</Label>
              <Input className="mt-1" name="school_district" required />
            </div>
            <div>
              <Label>Program name (optional)</Label>
              <Input
                className="mt-1"
                name="program_name"
                placeholder="Athletics, booster club, etc."
              />
            </div>
            <div>
              <Label>Street</Label>
              <Input className="mt-1" name="school_street" required />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>City</Label>
                <Input className="mt-1" name="school_city" required />
              </div>
              <div>
                <Label>State</Label>
                <Input className="mt-1" name="school_state" required />
              </div>
              <div>
                <Label>ZIP</Label>
                <Input className="mt-1" name="school_zip" required />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>First name</Label>
                <Input className="mt-1" name="admin_first_name" required />
              </div>
              <div>
                <Label>Last name</Label>
                <Input className="mt-1" name="admin_last_name" required />
              </div>
            </div>
            <div>
              <Label>Email (setup code goes here)</Label>
              <Input className="mt-1" name="admin_email" type="email" required />
            </div>
            <div>
              <Label>Phone</Label>
              <Input className="mt-1" name="admin_phone" required />
            </div>
            <div>
              <Label>Notes (optional)</Label>
              <Textarea className="mt-1" name="notes" rows={3} />
            </div>

            <div className="rounded-xl border bg-white p-4">
              <h2 className="font-semibold text-hh-dark">
                Payment Collection Services Agreement
              </h2>
              <div className="mt-3 max-h-64 overflow-y-auto pr-2">
                <PaymentCollectionAgreementBody />
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-800">
                {SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING}
              </p>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <Checkbox
                  checked={taxOk}
                  onCheckedChange={(v) => setTaxOk(v === true)}
                  className="mt-0.5"
                />
                <span>{SALES_TAX_ORG_ACKNOWLEDGMENT}</span>
              </label>
            </div>
            <div>
              <Label>Typed legal name (signature)</Label>
              <Input className="mt-1" name="signer_name" required />
            </div>
            <div>
              <Label>Title / role</Label>
              <Input
                className="mt-1"
                name="signer_title"
                placeholder="Athletic Director"
                required
              />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={esign}
                onCheckedChange={(v) => setEsign(v === true)}
              />
              <span>{PAYMENT_COLLECTION_AGREEMENT_ESIGN_CONSENT}</span>
            </label>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <Button
              className="bg-hh-primary text-white"
              disabled={loading}
              type="submit"
            >
              {loading ? "Submitting…" : `Submit request — ${BRAND.name}`}
            </Button>
          </form>
        )}
      </main>
      <MarketingFooter />
    </div>
  );
}
