"use client";

import { useState } from "react";
import Link from "next/link";
import { submitPaymentCollectionRequest } from "@/app/actions/request-payments";
import {
  PAYMENT_COLLECTION_AGREEMENT_ESIGN_CONSENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING,
  US_STATES,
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

export default function RegisterOrganizationPage() {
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
      school_state: String(fd.get("school_state") || "")
        .trim()
        .toUpperCase(),
      school_zip: String(fd.get("school_zip") || ""),
      program_name: String(fd.get("program_name") || "") || "Organization Account",
      admin_first_name: String(fd.get("admin_first_name") || ""),
      admin_last_name: String(fd.get("admin_last_name") || ""),
      admin_email: String(fd.get("admin_email") || ""),
      admin_phone: String(fd.get("admin_phone") || ""),
      notes: String(fd.get("notes") || "") || null,
      signer_name: String(fd.get("signer_name") || ""),
      signer_title: String(fd.get("signer_title") || ""),
      sales_tax_org_acknowledged: taxOk,
      request_source: "organization_registration",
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
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 lg:max-w-4xl lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          Organization Account
        </p>
        <h1 className="mt-2 text-3xl font-extrabold text-hh-dark">
          Register My Organization
        </h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Create a Main Organizer account for your organization — schools,
          booster clubs, youth sports, park district programs, and similar
          groups. Heart &amp; Hustle reviews every registration. After approval,
          you can run payment collection and request fundraisers from your
          organizer dashboard.
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-snug text-slate-600 sm:space-y-1.5">
          <li>
            Payment Collection Services Agreement is signed here (required for
            the Organization Account).
          </li>
          <li>
            Fundraising uses a separate agreement — signed only when you request
            a fundraiser.
          </li>
          <li>
            One Main Organizer account per organization. If yours already has an
            account, ask that admin for an invite instead of registering again.
          </li>
        </ul>
        <p className="mt-3 text-sm text-slate-600">
          Only need one product right now?{" "}
          <Link href="/request-payments" className="text-hh-primary underline">
            Collect Payments
          </Link>
          {" · "}
          <Link
            href="/request-fundraiser"
            className="text-hh-primary underline"
          >
            Request a Fundraiser
          </Link>
        </p>

        {done ? (
          <div className="mt-8 rounded-xl border bg-white p-6 text-sm text-slate-700">
            <p className="font-semibold text-hh-dark">Registration Received</p>
            <p className="mt-2 leading-relaxed">
              Heart &amp; Hustle will review your organization. When approved,
              we email a setup code to the Main Organizer Contact you listed.
              Use Organizer Login → Start With My Code to activate your account.
            </p>
          </div>
        ) : (
          <form className="mt-8 space-y-4" onSubmit={(e) => void onSubmit(e)}>
            <div>
              <Label>Organization Name</Label>
              <Input className="mt-1" name="organization_name" required />
            </div>
            <div>
              <Label>District or Legal Entity</Label>
              <Input className="mt-1" name="school_district" required />
              <p className="mt-1 text-xs text-slate-500">
                School district, park district, or legal entity name. If none
                applies, enter your organization&apos;s legal name.
              </p>
            </div>
            <div>
              <Label>Primary Program (Optional)</Label>
              <Input
                className="mt-1"
                name="program_name"
                placeholder="Athletics, youth sports, park district club…"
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
                <Label htmlFor="school_state">State</Label>
                <select
                  id="school_state"
                  name="school_state"
                  required
                  defaultValue=""
                  autoComplete="address-level1"
                  className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <option value="" disabled>
                    Select state
                  </option>
                  {US_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>ZIP</Label>
                <Input className="mt-1" name="school_zip" required />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Payment collection is available nationwide. Fundraising campaigns
              remain Illinois only and use a separate request form.
            </p>

            <div className="border-t border-slate-200 pt-4">
              <p className="text-sm font-semibold text-hh-dark">
                Main Organizer Contact
              </p>
              <p className="mt-1 text-xs text-slate-500">
                This person receives the setup code and administers the
                Organization Account.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>First Name</Label>
                <Input className="mt-1" name="admin_first_name" required />
              </div>
              <div>
                <Label>Last Name</Label>
                <Input className="mt-1" name="admin_last_name" required />
              </div>
            </div>
            <div>
              <Label>Title / Role</Label>
              <Input
                className="mt-1"
                name="signer_title"
                placeholder="Athletic Director, Principal, Booster President…"
                required
              />
            </div>
            <div>
              <Label>Email (Setup Code Goes Here)</Label>
              <Input className="mt-1" name="admin_email" type="email" required />
            </div>
            <div>
              <Label>Phone</Label>
              <Input className="mt-1" name="admin_phone" required />
            </div>
            <div>
              <Label>Notes (Optional)</Label>
              <Textarea className="mt-1" name="notes" rows={3} />
            </div>

            <div className="rounded-xl border bg-white p-4">
              <h2 className="font-semibold text-hh-dark">
                Payment Collection Services Agreement
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Required to open the Organization Account for payment
                collection. Fundraising agreements are not signed on this form.
              </p>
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
              <Label>Typed Legal Name (Signature)</Label>
              <Input className="mt-1" name="signer_name" required />
              <p className="mt-1 text-xs text-slate-500">
                Your title above is used on the agreement and shown as Account
                Admin on your dashboard.
              </p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={esign}
                onCheckedChange={(v) => setEsign(v === true)}
              />
              <span>{PAYMENT_COLLECTION_AGREEMENT_ESIGN_CONSENT}</span>
            </label>
            {error ? (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            ) : null}
            <Button
              className="bg-hh-primary text-white"
              disabled={loading}
              type="submit"
            >
              {loading
                ? "Submitting…"
                : `Register Organization — ${BRAND.name}`}
            </Button>
          </form>
        )}
      </main>
      <MarketingFooter />
    </div>
  );
}
