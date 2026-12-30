import {
  ANDROID_PLAY_STORE_URL,
  IOS_APP_STORE_URL,
} from "@/lib/mobile-store-urls";
import { cn } from "@/lib/utils";

export function AppStoreLinks({
  title = "Keep everything in the app",
  description = "Download Heart & Hustle to keep tickets, events, payments, and fundraising in one place.",
  className,
  tone = "light",
}: {
  title?: string;
  description?: string;
  className?: string;
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <div
      className={cn(
        "rounded-xl border p-4 text-left",
        dark
          ? "border-white/15 bg-white/10 text-white"
          : "border-slate-200 bg-white text-slate-700",
        className
      )}
    >
      <p
        className={cn(
          "text-sm font-semibold",
          dark ? "text-white" : "text-hh-dark"
        )}
      >
        {title}
      </p>
      <p className={cn("mt-1 text-sm", dark ? "text-white/80" : "text-slate-600")}>
        {description}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={IOS_APP_STORE_URL}
          target="_blank"
          rel="noreferrer"
          className={cn(
            "inline-flex items-center rounded-md px-3 py-2 text-sm font-semibold",
            dark
              ? "bg-white text-hh-dark hover:bg-white/90"
              : "bg-hh-dark text-white hover:bg-hh-dark/90"
          )}
        >
          App Store
        </a>
        <a
          href={ANDROID_PLAY_STORE_URL}
          target="_blank"
          rel="noreferrer"
          className={cn(
            "inline-flex items-center rounded-md border px-3 py-2 text-sm font-semibold",
            dark
              ? "border-white/40 text-white hover:bg-white/10"
              : "border-slate-200 bg-white text-hh-dark hover:bg-slate-50"
          )}
        >
          Google Play
        </a>
      </div>
    </div>
  );
}

/** Compact store links for a top bar. */
export function AppStoreButtons() {
  const cls = "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-hh-dark hover:bg-slate-100";
  return (
    <div className="flex items-center gap-2" aria-label="Download the app" role="group">
      <span className="text-xs text-slate-500">Get the app</span>
      <a href={IOS_APP_STORE_URL} target="_blank" rel="noreferrer" className={cls}>App Store</a>
      <a href={ANDROID_PLAY_STORE_URL} target="_blank" rel="noreferrer" className={cls}>Google Play</a>
    </div>
  );
}
