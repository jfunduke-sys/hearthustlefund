import Link from "next/link";
import type { ReactNode } from "react";

export default function PastArchiveShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Account
            </p>
            <h1 className="text-2xl font-extrabold">{title}</h1>
            <p className="mt-1 text-sm text-white/80">{description}</p>
          </div>
          <Link
            href="/organizer"
            className="rounded-md border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
          >
            ← Organizer Home
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">{children}</main>
    </div>
  );
}
