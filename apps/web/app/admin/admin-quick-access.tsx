import Link from "next/link";

export type AdminQuickAccessCounts = {
  openFundraiserRequests: number;
  openOrganizationRequests: number;
  openPaymentRequests: number;
  activePaymentCampaigns: number;
  activeFundraisers: number;
  activeOrganizations: number;
  closedFundraisers: number;
  closedPaymentCampaigns: number;
  closedOrganizations: number;
};

const ITEMS: {
  href: string;
  label: string;
  countKey: keyof AdminQuickAccessCounts;
  group: "Inbox" | "Active" | "Closed";
}[] = [
  {
    href: "/admin/inbox/fundraisers",
    label: "Open Fundraiser Requests",
    countKey: "openFundraiserRequests",
    group: "Inbox",
  },
  {
    href: "/admin/inbox/organizations",
    label: "Open Organization Registration Requests",
    countKey: "openOrganizationRequests",
    group: "Inbox",
  },
  {
    href: "/admin/inbox/payments",
    label: "Open Payment Campaign Requests",
    countKey: "openPaymentRequests",
    group: "Inbox",
  },
  {
    href: "/admin/payments?status=open",
    label: "Active Payment Campaigns",
    countKey: "activePaymentCampaigns",
    group: "Active",
  },
  {
    href: "/admin/fundraisers?status=active",
    label: "Active Fundraising Campaigns",
    countKey: "activeFundraisers",
    group: "Active",
  },
  {
    href: "/admin/organizations?status=active",
    label: "Active Registered Organizations",
    countKey: "activeOrganizations",
    group: "Active",
  },
  {
    href: "/admin/fundraisers?status=closed",
    label: "Closed Fundraisers",
    countKey: "closedFundraisers",
    group: "Closed",
  },
  {
    href: "/admin/payments?status=closed",
    label: "Closed Payment Campaigns",
    countKey: "closedPaymentCampaigns",
    group: "Closed",
  },
  {
    href: "/admin/organizations?status=closed",
    label: "Closed Organization Accounts",
    countKey: "closedOrganizations",
    group: "Closed",
  },
];

export function AdminQuickAccess({
  counts,
  currentPath,
}: {
  counts: AdminQuickAccessCounts;
  currentPath?: string;
}) {
  return (
    <nav aria-label="SuperAdmin quick access" className="space-y-4 print:hidden">
      <div className="flex flex-wrap gap-2 text-sm">
        <Link
          href="/admin"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
        >
          Overview
        </Link>
        <Link
          href="/admin/fundraisers?status=active"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
        >
          Fundraisers
        </Link>
        <Link
          href="/admin/payments?status=open"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
        >
          Payments
        </Link>
        <Link
          href="/admin/organizations?status=active"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
        >
          Organizations
        </Link>
        <Link
          href="/admin/agreement"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
        >
          Program Agreement
        </Link>
      </div>

      {(["Inbox", "Active", "Closed"] as const).map((group) => (
        <section key={group} aria-labelledby={`quick-${group}`}>
          <h2
            id={`quick-${group}`}
            className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500"
          >
            {group}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ITEMS.filter((item) => item.group === group).map((item) => {
              const active = currentPath === item.href;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={`flex items-center justify-between rounded-lg border px-3 py-3 ${
                      active
                        ? "border-hh-primary bg-white shadow-sm"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <span className="pr-3 text-sm font-medium text-slate-800">
                      {item.label}
                    </span>
                    <span className="text-lg font-bold tabular-nums text-hh-dark">
                      {counts[item.countKey]}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}
