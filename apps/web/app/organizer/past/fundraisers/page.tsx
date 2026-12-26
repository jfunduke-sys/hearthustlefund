import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadPastFundraiserArchive } from "@/lib/past-archive";
import PastArchiveClient from "../past-archive-client";
import PastArchiveShell from "../past-archive-shell";

export default async function PastFundraisersPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer/past/fundraisers");

  const rows = await loadPastFundraiserArchive(user.id);

  return (
    <PastArchiveShell
      title="Past Fundraisers"
      description="Closed and paid out. Search by name, team/club, or date. Download the CSV if you need the records."
    >
      <PastArchiveClient
        rows={rows}
        nameHeader="Fundraiser"
        emptyText="No past fundraisers yet."
      />
    </PastArchiveShell>
  );
}
