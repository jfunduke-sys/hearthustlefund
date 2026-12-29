import type { ReactNode } from "react";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { MarketingSiteHeader } from "@/components/marketing-site-header";

export function TermsPageShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="hh-paper min-h-screen">
      <MarketingSiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 text-slate-700">
        <Link href="/" className="text-sm text-hh-primary hover:underline">
          ← Home
        </Link>
        <h1 className="mt-6 font-display text-4xl font-medium tracking-tight text-hh-dark">
          {title}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          {BRAND.name}
          <span className="text-slate-400"> · </span>
          <Link href="/terms" className="text-hh-primary hover:underline">
            Terms of Service
          </Link>
          <span className="text-slate-400"> · </span>
          <Link href="/privacy" className="text-hh-primary hover:underline">
            Privacy Policy
          </Link>
        </p>
        {children}
        <p className="mt-10 text-center text-sm text-slate-500">
          Questions:{" "}
          <a
            className="text-hh-primary underline"
            href="mailto:support@hearthustlefund.com"
          >
            support@hearthustlefund.com
          </a>
          . Privacy:{" "}
          <a
            className="text-hh-primary underline"
            href="mailto:privacy@hearthustlefund.com"
          >
            privacy@hearthustlefund.com
          </a>
          .
        </p>
      </main>
    </div>
  );
}

export function TermsAgreementNav({
  current,
}: {
  current: "organization" | "fundraiser" | "both";
}) {
  const itemClass = (key: typeof current) =>
    key === current
      ? "font-semibold text-hh-dark"
      : "text-hh-primary underline underline-offset-2 hover:text-hh-primary/90";

  return (
    <nav
      className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm"
      aria-label="Program agreements"
    >
      <Link href="/terms/organization" className={itemClass("organization")}>
        Organization Agreement
      </Link>
      <Link href="/terms/fundraiser" className={itemClass("fundraiser")}>
        Fundraiser Agreement
      </Link>
      <Link href="/terms/both" className={itemClass("both")}>
        View both
      </Link>
    </nav>
  );
}
