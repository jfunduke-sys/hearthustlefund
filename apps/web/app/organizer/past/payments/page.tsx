import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadPastPaymentArchive } from "@/lib/past-archive";
import PastArchiveClient from "../past-archive-client";
import PastArchiveShell from "../past-archive-shell";

export default async function PastPaymentCampaignsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer/past/payments");

  const rows = await loadPastPaymentArchive(user.id, "payment");

  return (
    <PastArchiveShell
      title="Past Payment Campaigns"
      description="Closed and paid out. Search by name, team/activity, date, or co-organizer. Download the CSV if you need the records."
    >
      <PastArchiveClient
        rows={rows}
        nameHeader="Campaign"
        emptyText="No past payment campaigns yet."
      />
    </PastArchiveShell>
  );
}
