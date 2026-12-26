import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PastArchiveShell from "./past-archive-shell";

export default async function OrganizerPastPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer/past");

  const links = [
    {
      href: "/organizer/past/payments",
      title: "Past Payment Campaigns",
      description: "Closed and paid-out dues, fees, and other program payments.",
    },
    {
      href: "/organizer/past/events",
      title: "Past Events",
      description: "Closed and paid-out ticketed or free events.",
    },
    {
      href: "/organizer/past/fundraisers",
      title: "Past Fundraisers",
      description: "Closed and paid-out fundraising campaigns.",
    },
  ];

  return (
    <PastArchiveShell
      title="Past Records"
      description="Closed and paid out. Each list has a CSV download only."
    >
      <div className="grid gap-4 md:grid-cols-3">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="rounded-xl border bg-white p-5 hover:border-hh-primary"
          >
            <h2 className="font-semibold text-hh-dark">{link.title}</h2>
            <p className="mt-2 text-sm text-slate-600">{link.description}</p>
          </Link>
        ))}
      </div>
    </PastArchiveShell>
  );
}
