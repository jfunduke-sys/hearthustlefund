# Stripe Connect — payment collection campaigns

Fundraising still uses **manual H&H payouts** after a campaign ends (no coach payout button).

**Payment collection** uses Stripe Connect so the org admin can pay out **one payment campaign’s current net balance** at a time (field trip, dues drive, etc.). Other campaigns and fundraising donations are not included in that transfer.

## Model

- Checkout still charges the **platform** Stripe account (same EPF as today).
- Org allocation is recorded on `program_payments` under a `payment_campaign_id`.
- **Campaign total** = lifetime org allocation for that campaign.
- **Current net** = campaign total − successful Connect transfers for that campaign.
- **Payout** creates a Stripe `Transfer` of current net only to the payment account’s Express Connect account.

## Setup (ops)

1. Enable Connect in the Stripe Dashboard (Express).
2. Org account admin opens `/org/payments` → **Connect Stripe** and finishes onboarding.
3. Webhook must receive `account.updated` (and existing `checkout.session.completed`).
4. Test in Stripe test mode before live.

## Not in scope here

- Fundraising Connect / coach self-serve donation payouts.
- Destination charges on Checkout (optional later).
- Automatic payout on campaign close (admin clicks **Payout**, then may **Close**).
