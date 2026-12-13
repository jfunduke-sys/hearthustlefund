import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import { QrFlyer } from "@/components/qr-flyer";

export default async function PayPrintPage({
  params,
}: {
  params: { token: string };
}) {
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("title, fundraiser_id, payment_account_id, unique_link_token, status")
    .eq("unique_link_token", params.token)
    .maybeSingle();
  if (!bill || bill.status === "cancelled") notFound();
  let orgLine = "Program payment";
  if (bill.payment_account_id) {
    const { data: acct } = await admin
      .from("payment_accounts")
      .select("organization_name, program_name")
      .eq("id", bill.payment_account_id)
      .maybeSingle();
    if (!acct) notFound();
    orgLine = `${acct.program_name} · ${acct.organization_name}`;
  } else if (bill.fundraiser_id) {
    const { data: fr } = await admin
      .from("fundraisers")
      .select("school_name, team_name")
      .eq("id", bill.fundraiser_id)
      .single();
    if (!fr) notFound();
    orgLine = `${fr.team_name} · ${fr.school_name}`;
  } else {
    notFound();
  }
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  const url = `${base}/pay/${encodeURIComponent(params.token)}`;
  return (
    <QrFlyer
      orgLine={orgLine}
      title={bill.title}
      instructions="Scan the code or open the link to pay. This is a program payment, not a charitable donation."
      pageUrl={url}
      brand={BRAND.name}
      kind="payment"
    />
  );
}
