"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { clearOrganizerTrail } from "@/components/organizer-nav";
import { useRouter } from "next/navigation";
import { formatShortUsDateRange } from "@heart-and-hustle/shared";
import { createClient } from "@/lib/supabase/client";
import { setPaymentAccountOrganizationLogo } from "@/app/actions/payment-accounts";
import { BRAND } from "@/lib/brand";
import { StatusBadge } from "@/components/status-badge";

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_MB = 5;

type CampaignRow = {
  id: string;
  title: string;
  activityName: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  scheduleLabel: string | null;
  campaignTotal: number;
  netBalance: number;
  lastPayoutAmount: number | null;
  participantCount: number;
  coOrganizersLabel: string;
  needsPayout?: boolean;
};

type FundraiserRow = {
  id: string;
  teamName: string;
  schoolName: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  raised: number;
  netBalance?: number;
  needsPayout?: boolean;
};

export default function OrganizerDashboardClient({
  schoolName,
  brandName = BRAND.name,
  paymentAccountId,
  canEditLogo,
  logoUrl,
  ownsPaymentAccount,
  paymentCampaigns,
  events,
  fundraiserRows,
}: {
  schoolName: string;
  brandName?: string;
  paymentAccountId: string | null;
  canEditLogo: boolean;
  logoUrl: string | null;
  ownsPaymentAccount: boolean;
  paymentCampaigns: CampaignRow[];
  events: CampaignRow[];
  fundraiserRows: FundraiserRow[];
}) {
  const router = useRouter();
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, start] = useTransition();
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const [logoMsg, setLogoMsg] = useState<string | null>(null);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) closeMenu();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeMenu();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, closeMenu]);

  function runLogo(fn: () => Promise<string>) {
    setLogoErr(null);
    setLogoMsg(null);
    start(async () => {
      try {
        setLogoMsg(await fn());
        router.refresh();
      } catch (e) {
        const raw = e instanceof Error ? e.message : "Could not update logo.";
        setLogoErr(
          raw.includes("Server Components render") || raw.includes("digest")
            ? "Could not update logo. If this keeps happening, confirm the Organization Logo migration ran in Supabase, then try again."
            : raw
        );
      }
    });
  }

  async function signOut() {
    closeMenu();
    const supabase = createClient();
    await supabase.auth.signOut();
    clearOrganizerTrail();
    router.replace("/");
    router.refresh();
  }

  function uploadLogoFile(file: File | null) {
    if (!file || !paymentAccountId) return;
    runLogo(async () => {
      if (!file.type.startsWith("image/")) {
        throw new Error("Choose a PNG, JPG, or WebP image.");
      }
      if (file.size > MAX_LOGO_BYTES) {
        throw new Error(`Logo must be ${MAX_LOGO_MB} MB or smaller.`);
      }
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in.");
      const safeName = file.name.replace(/[^\w.-]/g, "");
      const path = `${user.id}/payment-accounts/${paymentAccountId}-${Date.now()}-${safeName}`;
      const { error: upErr } = await supabase.storage
        .from("logos")
        .upload(path, file, {
          upsert: false,
          contentType: file.type || undefined,
        });
      if (upErr) throw new Error(upErr.message);
      const { data: pub } = supabase.storage.from("logos").getPublicUrl(path);
      await setPaymentAccountOrganizationLogo({
        paymentAccountId,
        logoUrl: pub.publicUrl,
      });
      return "Organization logo updated.";
    });
  }

  const schoolInitials = schoolName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const menuItemClass =
    "block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50";

  const paymentCreateHref = ownsPaymentAccount
    ? "/org/payments/new"
    : "/request-payments";
  const eventCreateHref = ownsPaymentAccount
    ? "/org/events/new"
    : "/request-payments";

  return (
    <div className="min-h-screen bg-[#f4f3f0] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-6 sm:px-8">
          <div className="flex min-w-0 items-center gap-5">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt={`${schoolName} logo`}
                className="h-16 w-16 shrink-0 object-contain"
              />
            ) : (
              <div
                className="flex h-16 w-16 shrink-0 items-center justify-center border border-slate-200 bg-slate-50 text-sm font-semibold tracking-wide text-slate-600"
                aria-hidden
              >
                {schoolInitials || "—"}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-[1.65rem] font-semibold leading-tight tracking-tight text-slate-900">
                {schoolName}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Organizer Dashboard · {brandName}
              </p>
            </div>
          </div>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              className="inline-flex items-center gap-2 border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-controls={menuId}
              onClick={() => setMenuOpen((o) => !o)}
            >
              Account
              <span className="text-slate-400" aria-hidden>
                ▾
              </span>
            </button>
            {menuOpen ? (
              <div
                id={menuId}
                role="menu"
                className="absolute right-0 z-20 mt-2 w-64 border border-slate-200 bg-white py-1 shadow-sm"
              >
                <p className="border-b border-slate-100 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Organization &amp; Account
                </p>
                {canEditLogo && paymentAccountId ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className={menuItemClass}
                      disabled={pending}
                      onClick={() => {
                        logoInputRef.current?.click();
                      }}
                    >
                      {logoUrl
                        ? "Change Organization Logo"
                        : "Upload Organization Logo"}
                    </button>
                    {logoUrl ? (
                      <button
                        type="button"
                        role="menuitem"
                        className={menuItemClass}
                        disabled={pending}
                        onClick={() => {
                          closeMenu();
                          runLogo(async () => {
                            await setPaymentAccountOrganizationLogo({
                              paymentAccountId,
                              logoUrl: null,
                            });
                            return "Organization logo removed.";
                          });
                        }}
                      >
                        Remove Organization Logo
                      </button>
                    ) : null}
                  </>
                ) : null}
                {ownsPaymentAccount ? (
                  <>
                    <Link
                      href="/org/payments"
                      role="menuitem"
                      className={menuItemClass}
                      onClick={closeMenu}
                    >
                      Payment Campaigns
                    </Link>
                    <Link
                      href="/org/events"
                      role="menuitem"
                      className={menuItemClass}
                      onClick={closeMenu}
                    >
                      Events
                    </Link>
                    <Link
                      href="/org/payouts"
                      role="menuitem"
                      className={menuItemClass}
                      onClick={closeMenu}
                    >
                      Payouts
                    </Link>
                  </>
                ) : (
                  <Link
                    href="/org/activate"
                    role="menuitem"
                    className={menuItemClass}
                    onClick={closeMenu}
                  >
                    Activate Payment-Collection Code
                  </Link>
                )}
                {paymentAccountId ? (
                  <>
                    <Link
                      href="/organizer/past/payments"
                      role="menuitem"
                      className={menuItemClass}
                      onClick={closeMenu}
                    >
                      Past Payment Campaigns
                    </Link>
                    <Link
                      href="/organizer/past/events"
                      role="menuitem"
                      className={menuItemClass}
                      onClick={closeMenu}
                    >
                      Past Events
                    </Link>
                  </>
                ) : null}
                <Link
                  href="/organizer/past/fundraisers"
                  role="menuitem"
                  className={menuItemClass}
                  onClick={closeMenu}
                >
                  Past Fundraisers
                </Link>
                {!ownsPaymentAccount ? (
                  <Link
                    href="/request-payments"
                    role="menuitem"
                    className={menuItemClass}
                    onClick={closeMenu}
                  >
                    Request Payment Collection
                  </Link>
                ) : null}
                <Link
                  href="/organizer/tutorials"
                  role="menuitem"
                  className={menuItemClass}
                  onClick={closeMenu}
                >
                  Tutorials
                </Link>
                <p className="mt-1 border-y border-slate-100 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Fundraising
                </p>
                <Link
                  href="/request-fundraiser"
                  role="menuitem"
                  className={menuItemClass}
                  onClick={closeMenu}
                >
                  Request a Fundraiser
                </Link>
                <Link
                  href="/coach/dashboard"
                  role="menuitem"
                  className={menuItemClass}
                  onClick={closeMenu}
                >
                  Fundraiser Dashboard
                </Link>
                <div className="mt-1 border-t border-slate-100 pt-1">
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItemClass}
                    onClick={() => void signOut()}
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : null}
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              tabIndex={-1}
              disabled={pending}
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                closeMenu();
                uploadLogoFile(file);
              }}
            />
          </div>
        </div>
        {logoErr ? (
          <p
            className="mx-auto max-w-7xl px-6 pb-3 text-sm text-red-700"
            role="alert"
          >
            {logoErr}
          </p>
        ) : null}
        {logoMsg ? (
          <p className="mx-auto max-w-7xl px-6 pb-3 text-sm text-emerald-800">
            {logoMsg}
          </p>
        ) : null}
      </header>

      <main className="mx-auto max-w-7xl space-y-12 px-6 py-10 sm:px-8">
        <p className="max-w-3xl text-sm text-slate-600">
          Open a campaign or event to manage it. Need help? Use{" "}
          <Link
            href="/organizer/tutorials"
            className="font-medium text-hh-primary underline"
          >
            Tutorials
          </Link>{" "}
          in the Account menu for step-by-step instructions.
        </p>

        {paymentCampaigns.some((c) => c.needsPayout) ||
        events.some((c) => c.needsPayout) ||
        fundraiserRows.some((f) => f.needsPayout) ? (
          <section className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
            <p className="text-sm font-semibold text-amber-950">
              Payout needed
            </p>
            <p className="mt-1 text-sm text-amber-900">
              These closed campaigns, events, or fundraisers still have money
              waiting to be paid out. Open each one and choose Get Payout.
            </p>
            <ul className="mt-2 space-y-1 text-sm">
              {[...paymentCampaigns, ...events]
                .filter((c) => c.needsPayout)
                .map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/org/payments/c/${encodeURIComponent(c.id)}`}
                      className="font-medium text-amber-950 underline"
                    >
                      {c.title}
                    </Link>
                    <span className="text-amber-900">
                      {" "}
                      · ${c.netBalance.toFixed(2)} ready
                    </span>
                  </li>
                ))}
              {fundraiserRows
                .filter((f) => f.needsPayout)
                .map((f) => (
                  <li key={f.id}>
                    <Link
                      href="/coach/dashboard"
                      className="font-medium text-amber-950 underline"
                    >
                      {f.teamName}
                    </Link>
                    <span className="text-amber-900">
                      {" "}
                      · ${(f.netBalance ?? 0).toFixed(2)} ready
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        ) : null}

        <CampaignSection
          title="Payment Campaigns"
          description="Dues, fees, trips, and other program payments. Separate from events and fundraising."
          createHref={paymentCreateHref}
          createLabel="Create New Payment Campaign"
          emptyText={
            ownsPaymentAccount
              ? "No payment campaigns yet. Create one to get started."
              : "No payment account yet. Use Account to activate a code or request payment collection."
          }
          rows={paymentCampaigns}
          dateHeader="Dates"
        />

        <CampaignSection
          title="Events"
          description="Ticketed or free events with door check-in. Status is Open, Active, or Closed."
          createHref={eventCreateHref}
          createLabel="Create New Event"
          emptyText={
            ownsPaymentAccount
              ? "No events yet. Create one to sell tickets or run a free event."
              : "No payment account yet. Use Account to activate a code or request payment collection."
          }
          rows={events}
          dateHeader="When"
        />

        <section>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Fundraisers
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Charitable donation campaigns. Separate from payment collection
                and events. New fundraiser requests must be approved by Heart
                &amp; Hustle. Approved fundraisers receive an HH code.
              </p>
            </div>
            <Link
              href="/coach/new-fundraiser"
              className="inline-flex items-center bg-hh-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-hh-primary/90"
            >
              Create New Fundraiser
            </Link>
          </div>

          <div className="overflow-x-auto border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 font-medium">Campaign</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Dates</th>
                  <th className="px-4 py-3 font-medium">Raised</th>
                </tr>
              </thead>
              <tbody>
                {fundraiserRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-slate-500">
                      No fundraisers yet. Use Create New Fundraiser with your
                      approved HH code, or Request a Fundraiser from Account.
                    </td>
                  </tr>
                ) : (
                  fundraiserRows.map((f) => {
                    const showSchool =
                      f.schoolName.trim().toLowerCase() !==
                      schoolName.trim().toLowerCase();
                    return (
                      <tr
                        key={f.id}
                        className={`border-t border-slate-100 hover:bg-slate-50/80 ${
                          f.needsPayout ? "bg-amber-50" : ""
                        }`}
                      >
                        <td className="px-4 py-3.5">
                          <Link
                            href="/coach/dashboard"
                            className="font-medium text-slate-900 hover:text-hh-primary"
                          >
                            {f.teamName}
                          </Link>
                          {showSchool ? (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {f.schoolName}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={f.status} />
                            {f.needsPayout ? (
                              <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                                Payout needed
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600">
                          {formatShortUsDateRange(f.startDate, f.endDate)}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-800">
                          ${f.raised.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

function CampaignSection({
  title,
  description,
  createHref,
  createLabel,
  emptyText,
  rows,
  dateHeader,
}: {
  title: string;
  description: string;
  createHref: string;
  createLabel: string;
  emptyText: string;
  rows: CampaignRow[];
  dateHeader: string;
}) {
  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">{description}</p>
        </div>
        <Link
          href={createHref}
          className="inline-flex items-center bg-hh-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-hh-primary/90"
        >
          {createLabel}
        </Link>
      </div>

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Participants</th>
              <th className="px-4 py-3 font-medium">Co-Organizers</th>
              <th className="px-4 py-3 font-medium">{dateHeader}</th>
              <th className="px-4 py-3 font-medium">Total</th>
              <th className="px-4 py-3 font-medium">Net</th>
              <th className="px-4 py-3 font-medium">Last Payout</th>
              <th className="px-4 py-3 font-medium"> </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-slate-500">
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((c) => (
                <tr
                  key={c.id}
                  className={`border-t border-slate-100 hover:bg-slate-50/80 ${
                    c.needsPayout ? "bg-amber-50" : ""
                  }`}
                >
                  <td className="px-4 py-3.5">
                    <Link
                      href={`/org/payments/c/${encodeURIComponent(c.id)}`}
                      className="font-medium text-slate-900 hover:text-hh-primary"
                    >
                      {c.title}
                    </Link>
                    {c.activityName ? (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {c.activityName}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={c.status} />
                      {c.needsPayout ? (
                        <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                          Payout needed
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-700">
                    {c.participantCount}
                  </td>
                  <td className="max-w-[12rem] truncate px-4 py-3.5 text-xs text-slate-600">
                    {c.coOrganizersLabel}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600">
                    {c.scheduleLabel ??
                      formatShortUsDateRange(c.startDate, c.endDate)}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-800">
                    ${c.campaignTotal.toFixed(2)}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-800">
                    {c.status === "closed" && c.netBalance <= 0
                      ? "—"
                      : `$${c.netBalance.toFixed(2)}`}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-xs text-slate-600">
                    {c.lastPayoutAmount != null
                      ? `$${c.lastPayoutAmount.toFixed(2)}`
                      : "—"}
                  </td>
                  <td className="px-4 py-3.5">
                    <a
                      className="text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-hh-primary"
                      href={`/api/org/payment-campaign-export?campaignId=${encodeURIComponent(c.id)}`}
                    >
                      CSV
                    </a>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
