import { BRAND } from "@/lib/brand";

export function QrFlyer({
  orgLine,
  title,
  instructions,
  pageUrl,
  brand,
  kind,
  logoUrl,
}: {
  orgLine: string;
  title: string;
  instructions: string;
  pageUrl: string;
  brand: string;
  kind: "donation" | "payment";
  logoUrl?: string | null;
}) {
  const qrSrc = `/api/qr?url=${encodeURIComponent(pageUrl)}`;
  return (
    <div className="min-h-screen bg-white p-8 text-hh-dark print:p-0">
      <style>{`@media print { header a { display: none; } }`}</style>
      <header className="mb-6 flex items-center justify-between print:hidden">
        <p className="text-sm text-slate-600">Print this page to PDF or paper.</p>
        <a href={pageUrl} className="text-sm text-hh-primary underline">
          Back
        </a>
      </header>
      <article className="mx-auto max-w-[7.5in] rounded-2xl border-2 border-hh-dark p-10 text-center">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt=""
            className="mx-auto mb-4 h-24 w-auto max-w-[280px] object-contain"
          />
        ) : (
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-hh-primary">
            {brand}
          </p>
        )}
        <p className="mt-3 text-lg font-medium text-slate-700">{orgLine}</p>
        <h1 className="mt-2 text-3xl font-extrabold">{title}</h1>
        <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-slate-600">
          {instructions}
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={qrSrc}
          alt=""
          width={280}
          height={280}
          className="mx-auto mt-8"
        />
        <p className="mt-6 break-all font-mono text-sm text-slate-800">{pageUrl}</p>
        {kind === "payment" ? (
          <p className="mt-4 text-xs text-slate-500">
            This is a program payment, not a charitable donation.
          </p>
        ) : null}
        <p className="mt-8 text-xs uppercase tracking-widest text-slate-400">
          {logoUrl ? `Powered by ${BRAND.name}` : BRAND.name}
        </p>
      </article>
    </div>
  );
}
