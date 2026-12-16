"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import type { ProgramBillKind } from "@heart-and-hustle/shared";
import { getPaymentMembership } from "@/app/actions/payment-accounts";

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

async function assertPaymentMember(paymentAccountId: string, userId: string) {
  const membership = await getPaymentMembership(userId, paymentAccountId);
  if (!membership) {
    throw new Error("You do not have access to this payment account.");
  }
  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select("id, status")
    .eq("id", paymentAccountId)
    .maybeSingle();
  if (!account || account.status === "cancelled") {
    throw new Error("This payment account is not active.");
  }
  return { admin, membership };
}

/** Account Admin can act on any campaign; co-organizers only on campaigns they were invited to. */
async function assertCampaignAccess(
  admin: ReturnType<typeof createAdminClient>,
  paymentAccountId: string,
  campaignId: string,
  userId: string,
  role: string
) {
  if (role === "owner") return;
  const { data } = await admin
    .from("payment_campaign_members")
    .select("id")
    .eq("payment_campaign_id", campaignId)
    .eq("payment_account_id", paymentAccountId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) {
    throw new Error("You do not have access to this campaign.");
  }
}

function revalidatePayments() {
  revalidatePath("/org/payments");
  revalidatePath("/coach/payments");
  revalidatePath("/organizer");
}

export async function createProgramBill(input: {
  paymentAccountId: string;
  paymentCampaignId: string;
  kind: ProgramBillKind;
  title: string;
  description?: string;
  payerName?: string;
  payerEmail?: string;
  payerPhone?: string;
  dueDate?: string | null;
  notes?: string;
  salesTaxOrgAcknowledged: boolean;
  lines: { description: string; quantity: number; unitAmount: number }[];
}) {
  const user = await requireUser();
  if (!input.salesTaxOrgAcknowledged) {
    throw new Error(
      "Confirm that your organization—not Heart & Hustle—is responsible for any sales tax."
    );
  }
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a title.");
  if (!["payment_request", "invoice", "team_dues"].includes(input.kind)) {
    throw new Error("Invalid type.");
  }
  const lines = input.lines
    .map((l) => ({
      description: l.description.trim(),
      quantity: Number(l.quantity) || 0,
      unitAmount: Number(l.unitAmount) || 0,
    }))
    .filter((l) => l.description.length > 0);
  if (lines.length < 1) throw new Error("Add at least one amount line.");
  const total = lines.reduce((s, l) => s + l.quantity * l.unitAmount, 0);
  if (total < MIN_DONATION_DOLLARS) {
    throw new Error(`Amount must be at least $${MIN_DONATION_DOLLARS}.`);
  }

  try {
    const { admin, membership } = await assertPaymentMember(
      input.paymentAccountId,
      user.id
    );
    await assertCampaignAccess(
      admin,
      input.paymentAccountId,
      input.paymentCampaignId,
      user.id,
      membership.role
    );
    const { syncExpiredPaymentCampaigns } = await import(
      "@/app/actions/payment-campaigns"
    );
    await syncExpiredPaymentCampaigns(input.paymentAccountId).catch(
      () => undefined
    );

    const { data: campaign, error: campErr } = await admin
      .from("payment_campaigns")
      .select("id, status, payment_account_id, start_date, end_date")
      .eq("id", input.paymentCampaignId)
      .eq("payment_account_id", input.paymentAccountId)
      .maybeSingle();
    if (campErr) {
      throw new Error(
        campErr.message.includes("start_date") || campErr.message.includes("end_date")
          ? "Campaign date columns are missing. Run the payment campaign dates migration in Supabase."
          : campErr.message
      );
    }
    if (!campaign) throw new Error("Campaign not found.");
    const { paymentCampaignAcceptsNewPayments } = await import(
      "@heart-and-hustle/shared"
    );
    if (
      !paymentCampaignAcceptsNewPayments({
        status: campaign.status as string,
        startDate: campaign.start_date as string | null,
        endDate: campaign.end_date as string | null,
      })
    ) {
      if (campaign.status !== "open") {
        throw new Error(
          "This campaign is closed. Reopen it or create a new one."
        );
      }
      throw new Error(
        "This campaign is outside its start/end dates. Adjust dates or create a new campaign."
      );
    }

    const { data: bill, error } = await admin
      .from("program_bills")
      .insert({
        payment_account_id: input.paymentAccountId,
        payment_campaign_id: input.paymentCampaignId,
        fundraiser_id: null,
        coach_id: user.id,
        athlete_id: null,
        kind: input.kind,
        status: "open",
        title,
        description: input.description?.trim() || null,
        payer_name: input.payerName?.trim() || null,
        payer_email: input.payerEmail?.trim() || null,
        payer_phone: input.payerPhone?.trim() || null,
        due_date: input.dueDate || null,
        notes: input.notes?.trim() || null,
        sales_tax_org_acknowledged: true,
      })
      .select("id, unique_link_token")
      .single();
    if (error || !bill) {
      throw new Error(
        error?.message?.includes("payment_campaign_id")
          ? "Payment campaign column is missing on bills. Run the payment campaigns migration in Supabase."
          : error?.message ?? "Could not create pay link."
      );
    }
    if (!bill.unique_link_token) {
      await admin.from("program_bills").delete().eq("id", bill.id);
      throw new Error("Pay link was created without a token. Try again.");
    }

    const { error: lineErr } = await admin.from("program_bill_lines").insert(
      lines.map((l, i) => ({
        bill_id: bill.id,
        description: l.description,
        quantity: l.quantity,
        unit_amount: l.unitAmount,
        sort_order: i,
      }))
    );
    if (lineErr) {
      await admin.from("program_bills").delete().eq("id", bill.id);
      throw new Error(lineErr.message);
    }

    // Skip revalidatePath here — refreshing during the action response can
    // surface opaque "Server Components render" digests in production.
    // Client calls router.refresh() after a successful create.
    return { id: bill.id as string, token: bill.unique_link_token as string };
  } catch (e) {
    if (e instanceof Error) throw new Error(e.message);
    throw new Error("Could not create pay link.");
  }
}

export async function cancelProgramBill(input: {
  paymentAccountId: string;
  billId: string;
}) {
  const user = await requireUser();
  const { admin, membership } = await assertPaymentMember(
    input.paymentAccountId,
    user.id
  );
  const { data: bill } = await admin
    .from("program_bills")
    .select("id, payment_campaign_id")
    .eq("id", input.billId)
    .eq("payment_account_id", input.paymentAccountId)
    .maybeSingle();
  if (!bill) throw new Error("Bill not found.");
  if (bill.payment_campaign_id) {
    await assertCampaignAccess(
      admin,
      input.paymentAccountId,
      bill.payment_campaign_id as string,
      user.id,
      membership.role
    );
  }
  const { error } = await admin
    .from("program_bills")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
    .eq("id", input.billId)
    .eq("payment_account_id", input.paymentAccountId)
    .in("status", ["draft", "open", "viewed", "overdue", "partially_paid"]);
  if (error) throw new Error(error.message);
  revalidatePayments();
}

export async function markProgramBillViewed(billId: string) {
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("id, status")
    .eq("id", billId)
    .maybeSingle();
  if (!bill) return;
  if (bill.status === "open") {
    await admin
      .from("program_bills")
      .update({ status: "viewed", viewed_at: new Date().toISOString() })
      .eq("id", billId)
      .eq("status", "open");
  }
}
