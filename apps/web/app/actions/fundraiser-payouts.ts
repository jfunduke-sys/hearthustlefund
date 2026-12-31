"use server";

import { revalidatePath } from "next/cache";
import Stripe from "stripe";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fundraiserMoneyKey, stripeRefusedTransfer, TRANSFER_UNCONFIRMED, withMoneyLock } from "@/lib/money-lock";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { fundraiserIsClosed } from "@/lib/campaign-archive";
import {
  computePayoutOptions,
  isPayoutMethod,
  roundMoney,
  type PayoutMethod,
} from "@heart-and-hustle/shared";

async function requireCoach() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

function revalidateFundraiser(fundraiserId: string) {
  revalidatePath("/coach/dashboard");
  revalidatePath("/admin");
  revalidatePath(`/admin/fundraisers/${fundraiserId}`);
}

export async function getFundraiserPayoutBalance(fundraiserId: string) {
  const admin = createAdminClient();
  const { data: donations, error: donationsErr } = await admin
    .from("donations")
    .select("amount")
    .eq("fundraiser_id", fundraiserId);
  const { data: payouts, error: payoutsErr } = await admin
    .from("fundraiser_payouts")
    .select("amount, status")
    .eq("fundraiser_id", fundraiserId)
    .in("status", ["pending", "paid"]);
  // A failed read must never look like nothing was paid out.
  if (donationsErr || payoutsErr) throw new Error((donationsErr ?? payoutsErr)!.message);

  const collected = roundMoney(
    (donations ?? []).reduce((s, d) => s + Number(d.amount || 0), 0)
  );
  const paidOut = roundMoney(
    (payouts ?? []).reduce((s, p) => s + Number(p.amount || 0), 0)
  );
  return {
    campaignTotal: collected,
    totalPaidOut: paidOut,
    netBalance: roundMoney(collected - paidOut),
  };
}

export async function requestFundraiserPayout(input: {
  fundraiserId: string;
  method: PayoutMethod;
}) {
  const user = await requireCoach();
  const { data: owned } = await createAdminClient()
    .from("fundraisers")
    .select("id")
    .eq("id", input.fundraiserId)
    .eq("coach_id", user.id)
    .maybeSingle();
  if (!owned) throw new Error("Fundraiser not found.");
  return withMoneyLock(fundraiserMoneyKey(owned.id as string), () => requestFundraiserPayoutLocked(input));
}

async function requestFundraiserPayoutLocked(input: {
  fundraiserId: string;
  method: PayoutMethod;
}) {
  const user = await requireCoach();
  if (!isPayoutMethod(input.method)) {
    throw new Error("Choose check or bank transfer.");
  }

  const admin = createAdminClient();
  const { data: fundraiser } = await admin
    .from("fundraisers")
    .select(
      "id, coach_id, school_name, team_name, status, end_date, stripe_connect_account_id, stripe_connect_payouts_enabled"
    )
    .eq("id", input.fundraiserId)
    .maybeSingle();
  if (!fundraiser || fundraiser.coach_id !== user.id) {
    throw new Error("Fundraiser not found.");
  }
  if (!fundraiserIsClosed(fundraiser.status, fundraiser.end_date)) {
    throw new Error("Payout is available after the fundraiser ends.");
  }

  const balance = await getFundraiserPayoutBalance(input.fundraiserId);
  if (balance.netBalance < MIN_DONATION_DOLLARS) {
    throw new Error(
      `Nothing to payout (available must be at least $${MIN_DONATION_DOLLARS}).`
    );
  }

  const quote = computePayoutOptions(balance.netBalance);
  const option = input.method === "check" ? quote.check : quote.connect;
  const now = new Date().toISOString();

  if (input.method === "check") {
    const { error } = await admin.from("fundraiser_payouts").insert({
      fundraiser_id: input.fundraiserId,
      method: "check",
      amount: option.grossAmount,
      fee_amount: 0,
      net_amount: option.netAmount,
      status: "pending",
      requested_by: user.id,
    });
    if (error) throw new Error(error.message);
    await admin
      .from("fundraisers")
      .update({
        last_payout_amount: option.netAmount,
        last_payout_at: now,
      })
      .eq("id", input.fundraiserId);
    revalidateFundraiser(input.fundraiserId);
    return {
      method: "check" as const,
      amount: option.grossAmount,
      feeAmount: 0,
      netAmount: option.netAmount,
      campaignTotal: balance.campaignTotal,
    };
  }

  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");
  if (!fundraiser.stripe_connect_account_id) {
    throw new Error("Connect Stripe before using bank transfer.");
  }
  if (!fundraiser.stripe_connect_payouts_enabled) {
    throw new Error(
      "Stripe Connect onboarding is incomplete. Finish bank setup, then try again."
    );
  }
  if (option.netAmount < MIN_DONATION_DOLLARS) {
    throw new Error("Net after transfer fee is too small to send.");
  }

  const stripe = new Stripe(sk);
  const { data: payoutRow, error: insErr } = await admin
    .from("fundraiser_payouts")
    .insert({
      fundraiser_id: input.fundraiserId,
      method: "connect",
      amount: option.grossAmount,
      fee_amount: option.feeAmount,
      net_amount: option.netAmount,
      status: "pending",
      requested_by: user.id,
    })
    .select("id")
    .single();
  if (insErr || !payoutRow) {
    throw new Error(insErr?.message ?? "Could not create payout record.");
  }

  try {
    const transfer = await stripe.transfers.create({
      amount: Math.round(option.netAmount * 100),
      currency: "usd",
      destination: fundraiser.stripe_connect_account_id,
      description: `H&H fundraiser: ${fundraiser.team_name} · ${fundraiser.school_name}`,
      metadata: {
        hh_product: "fundraiser",
        fundraiser_id: input.fundraiserId,
        fundraiser_payout_id: payoutRow.id,
        payout_method: "connect",
        fee_amount: String(option.feeAmount),
      },
    }, { idempotencyKey: `payout-${payoutRow.id}` });
    await admin
      .from("fundraiser_payouts")
      .update({
        status: "paid",
        stripe_transfer_id: transfer.id,
        paid_at: now,
      })
      .eq("id", payoutRow.id);
    await admin
      .from("fundraisers")
      .update({
        last_payout_amount: option.netAmount,
        last_payout_at: now,
      })
      .eq("id", input.fundraiserId);
    revalidateFundraiser(input.fundraiserId);
    return {
      method: "connect" as const,
      amount: option.grossAmount,
      feeAmount: option.feeAmount,
      netAmount: option.netAmount,
      transferId: transfer.id,
      campaignTotal: balance.campaignTotal,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Stripe transfer failed.";
    if (!stripeRefusedTransfer(e)) {
      console.error("[payout unconfirmed]", payoutRow.id, message);
      await admin.from("fundraiser_payouts").update({ failure_message: message }).eq("id", payoutRow.id);
      throw new Error(TRANSFER_UNCONFIRMED);
    }
    await admin
      .from("fundraiser_payouts")
      .update({ status: "failed", failure_message: message })
      .eq("id", payoutRow.id);
    throw new Error(message);
  }
}

export async function startFundraiserConnectOnboarding(
  fundraiserId: string
): Promise<{ url: string } | { error: string }> {
  try {
    const user = await requireCoach();
    const sk = process.env.STRIPE_SECRET_KEY;
    if (!sk) return { error: "Stripe is not configured." };
    const base =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      "https://www.hearthustlefund.com";

    const admin = createAdminClient();
    const { data: fundraiser } = await admin
      .from("fundraisers")
      .select("id, coach_id, school_name, team_name, stripe_connect_account_id")
      .eq("id", fundraiserId)
      .maybeSingle();
    if (!fundraiser || fundraiser.coach_id !== user.id) {
      return { error: "Fundraiser not found." };
    }

    const stripe = new Stripe(sk);
    let connectId = fundraiser.stripe_connect_account_id as string | null;
    if (!connectId) {
      const created = await stripe.accounts.create({
        type: "express",
        country: "US",
        email: user.email ?? undefined,
        business_profile: {
          name: `${fundraiser.team_name} · ${fundraiser.school_name}`,
          product_description: "School / team fundraising disbursements",
        },
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: {
          fundraiser_id: fundraiserId,
          hh_product: "fundraiser",
        },
      });
      connectId = created.id;
      const { error: saveError } = await admin
        .from("fundraisers")
        .update({ stripe_connect_account_id: connectId })
        .eq("id", fundraiserId);
      if (saveError) return { error: saveError.message };
    }

    const link = await stripe.accountLinks.create({
      account: connectId,
      refresh_url: `${base}/coach/dashboard?connect=refresh`,
      return_url: `${base}/coach/dashboard?connect=return`,
      type: "account_onboarding",
    });
    if (!link.url) return { error: "Stripe did not return a setup link." };
    return { url: link.url };
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Could not start Stripe setup.";
    console.error("Fundraiser Connect onboarding failed:", message);
    return { error: message };
  }
}

/** SuperAdmin: mark a pending fundraiser check as mailed. */
export async function adminMarkFundraiserCheckPaid(
  payoutId: string,
  note?: string
) {
  const { assertSuperAdmin } = await import("@/app/actions/admin");
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("fundraiser_payouts")
    .select("id, fundraiser_id, method, status")
    .eq("id", payoutId)
    .maybeSingle();
  if (!row) throw new Error("Payout not found.");
  if (row.method !== "check") {
    throw new Error("Only check payouts are marked paid manually.");
  }
  if (row.status !== "pending") {
    throw new Error("This payout is not pending.");
  }
  const { error } = await admin
    .from("fundraiser_payouts")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      admin_note: note?.trim() || null,
    })
    .eq("id", payoutId);
  if (error) throw new Error(error.message);
  revalidateFundraiser(row.fundraiser_id);
}

export async function adminListFundraiserPayouts(fundraiserId: string) {
  const { assertSuperAdmin } = await import("@/app/actions/admin");
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("fundraiser_payouts")
    .select(
      "id, method, amount, fee_amount, net_amount, status, stripe_transfer_id, failure_message, admin_note, paid_at, created_at"
    )
    .eq("fundraiser_id", fundraiserId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function refreshFundraiserConnectStatus(fundraiserId: string) {
  const user = await requireCoach();
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) return { ok: false as const };

  const admin = createAdminClient();
  const { data: fundraiser } = await admin
    .from("fundraisers")
    .select("coach_id, stripe_connect_account_id")
    .eq("id", fundraiserId)
    .maybeSingle();
  if (!fundraiser || fundraiser.coach_id !== user.id) {
    return { ok: false as const };
  }
  if (!fundraiser.stripe_connect_account_id) return { ok: false as const };

  const stripe = new Stripe(sk);
  const conn = await stripe.accounts.retrieve(
    fundraiser.stripe_connect_account_id
  );
  await admin
    .from("fundraisers")
    .update({
      stripe_connect_details_submitted: Boolean(conn.details_submitted),
      stripe_connect_charges_enabled: Boolean(conn.charges_enabled),
      stripe_connect_payouts_enabled: Boolean(conn.payouts_enabled),
    })
    .eq("id", fundraiserId);
  revalidateFundraiser(fundraiserId);
  return {
    ok: true as const,
    payoutsEnabled: Boolean(conn.payouts_enabled),
  };
}
