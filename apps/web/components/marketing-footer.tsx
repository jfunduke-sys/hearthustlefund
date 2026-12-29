import Link from "next/link";

export function MarketingFooter({
  includeSms = true,
  tone = "paper",
}: {
  includeSms?: boolean;
  tone?: "paper" | "dark";
}) {
  const dark = tone === "dark";

  return (
    <footer
      className={
        dark
          ? "border-t border-white/10 px-6 py-10 sm:px-10"
          : "border-t border-black/10 px-6 py-10 sm:px-10"
      }
    >
      <nav
        className={
          dark
            ? "flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-white/85"
            : "flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-neutral-700"
        }
        aria-label="Footer"
      >
        <Link href="/my" className="underline underline-offset-2">
          My Tickets
        </Link>
        <span className={dark ? "text-white/40" : "text-neutral-400"} aria-hidden>
          ·
        </span>
        <Link href="/how-it-works" className="underline underline-offset-2">
          How It Works
        </Link>
        <span className={dark ? "text-white/40" : "text-neutral-400"} aria-hidden>
          ·
        </span>
        <Link href="/request-payments" className="underline underline-offset-2">
          Collect Payments
        </Link>
        <span className={dark ? "text-white/40" : "text-neutral-400"} aria-hidden>
          ·
        </span>
        <Link href="/#events" className="underline underline-offset-2">
          Events &amp; Ticketing
        </Link>
        <span className={dark ? "text-white/40" : "text-neutral-400"} aria-hidden>
          ·
        </span>
        <Link href="/request-fundraiser" className="underline underline-offset-2">
          Request a Fundraiser
        </Link>
      </nav>
      <p
        className={
          dark
            ? "mt-5 text-center text-sm text-white/75"
            : "mt-5 text-center text-sm text-neutral-600"
        }
      >
        <Link href="/privacy" className="underline underline-offset-2">
          Privacy Policy
        </Link>
        <span className={dark ? "mx-2 text-white/40" : "mx-2 text-neutral-400"} aria-hidden>
          ·
        </span>
        <Link href="/terms" className="underline underline-offset-2">
          Terms of Service
        </Link>
        {includeSms ? (
          <>
            <span className={dark ? "mx-2 text-white/40" : "mx-2 text-neutral-400"} aria-hidden>
              ·
            </span>
            <Link href="/sms-reminders" className="underline underline-offset-2">
              SMS Reminders
            </Link>
          </>
        ) : null}
      </p>
    </footer>
  );
}
