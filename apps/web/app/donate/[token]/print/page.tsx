import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import { QrFlyer } from "@/components/qr-flyer";

export default async function DonatePrintPage({
  params,
}: {
  params: { token: string };
}) {
  const admin = createAdminClient();
  const { data: athlete } = await admin
    .from("athletes")
    .select("full_name, unique_link_token, fundraiser_id")
    .eq("unique_link_token", params.token)
    .maybeSingle();
  if (!athlete) notFound();
  const { data: fr } = await admin
    .from("fundraisers")
    .select("school_name, team_name, status")
    .eq("id", athlete.fundraiser_id)
    .single();
  if (!fr || fr.status !== "active") notFound();
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  const url = `${base}/donate/${encodeURIComponent(params.token)}`;
  return (
    <QrFlyer
      orgLine={`${fr.team_name} · ${fr.school_name}`}
      title={`Donate to ${athlete.full_name}`}
      instructions="Scan the code or open the link to give. 100% of your stated donation goes to this program."
      pageUrl={url}
      brand={BRAND.name}
      kind="donation"
    />
  );
}
