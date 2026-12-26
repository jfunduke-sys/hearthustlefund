import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadPastPaymentArchive } from "@/lib/past-archive";
import PastArchiveClient from "../past-archive-client";
import PastArchiveShell from "../past-archive-shell";

export default async function PastEventsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer/past/events");

  const rows = await loadPastPaymentArchive(user.id, "event");

  return (
    <PastArchiveShell
      title="Past Events"
      description="Closed and paid out. Search by name, team/activity, event date, or co-organizer. Download the CSV if you need the records."
    >
      <PastArchiveClient
        rows={rows}
        nameHeader="Event"
        emptyText="No past events yet."
      />
    </PastArchiveShell>
  );
}
