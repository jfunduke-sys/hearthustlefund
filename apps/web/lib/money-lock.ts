import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/** Longer than Stripe's 80 second request timeout. */
const LOCK_SECONDS = 300;

export const MONEY_LOCK_BUSY =
  "Another payout or refund is already in progress here. Wait a moment, refresh, and check the balance.";

// Postgres accepts several spellings of one id, so reduce them to one key.
const sameId = (id: string) => id.toLowerCase().replace(/[^0-9a-f]/g, "");
export const campaignMoneyKey = (id: string) => `campaign:${sameId(id)}`;
export const fundraiserMoneyKey = (id: string) => `fundraiser:${sameId(id)}`;

/** Runs one payout or refund at a time for a campaign or fundraiser. */
export async function withMoneyLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  const admin = createAdminClient();
  const holder = randomUUID();
  const { data, error } = await admin.rpc("acquire_money_lock", {
    p_key: key,
    p_holder: holder,
    p_seconds: LOCK_SECONDS,
  });
  if (error) {
    console.error("[money lock]", error.message);
    throw new Error("Could not start this request safely. Please try again.");
  }
  if (data !== true) throw new Error(MONEY_LOCK_BUSY);
  try {
    return await run();
  } finally {
    const released = await admin
      .from("money_movement_locks")
      .delete()
      .eq("lock_key", key)
      .eq("holder", holder);
    if (released.error) console.error("[money lock release]", released.error.message);
  }
}

/**
 * True when Stripe clearly refused the transfer. After a timeout or a Stripe
 * outage the money may have moved, so the payout must stay reserved.
 */
export function stripeRefusedTransfer(e: unknown): boolean {
  const err = e as { type?: string; statusCode?: number } | null;
  const status = err?.statusCode ?? 0;
  return status >= 400 && status < 500 && status !== 409;
}

export const TRANSFER_UNCONFIRMED =
  "We could not confirm this transfer with Stripe. The amount stays on hold so it is not sent twice. Contact Heart & Hustle support.";
