import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** A management section that starts closed and opens in place. */
export function CollapsibleSection({
  title,
  summary,
  children,
  className = "",
}: {
  title: string;
  summary?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={`group rounded-xl border bg-white ${className}`}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-4 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hh-primary/40 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <span className="font-semibold text-hh-dark">{title}</span>
          {summary ? <span className="text-sm tabular-nums text-slate-600">{summary}</span> : null}
        </span>
        <ChevronDown aria-hidden className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-slate-100 px-5 pb-5 pt-4">{children}</div>
    </details>
  );
}
