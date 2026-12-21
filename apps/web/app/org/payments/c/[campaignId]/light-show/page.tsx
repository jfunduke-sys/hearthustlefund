import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import LightShowController from "./light-show-controller";

export default async function EventLightShowPage({
  params,
}: {
  params: { campaignId: string };
}) {
  const campaignId = params.campaignId;
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(
      `/coach/login?next=/org/payments/c/${encodeURIComponent(campaignId)}/light-show`
    );
  }

  let access;
  try {
    access = await requireEventCheckInAccess({
      userId: user.id,
      campaignId,
    });
  } catch {
    notFound();
  }

  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">
              Crowd light show
            </p>
            <h1 className="text-lg font-bold">{access.campaignTitle}</h1>
            <p className="text-xs text-slate-400">
              {access.programName} · {access.organizationName}
            </p>
          </div>
          <Link
            href={`/org/payments/c/${encodeURIComponent(campaignId)}`}
            className="text-sm text-amber-200 underline"
          >
            Event page
          </Link>
        </div>
      </header>
      <LightShowController campaignId={campaignId} appBase={base} />
    </div>
  );
}
