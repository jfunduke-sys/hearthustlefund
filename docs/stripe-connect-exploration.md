# Stripe Connect — payment collection campaigns

Fundraising still uses **manual H&H payouts** after a campaign ends (no coach payout button).

**Payment collection** and **fundraisers** both offer dual payouts: **check** (2–3 business days, no electronic transfer fee) or **Stripe Connect bank transfer** (usually 1–2 business days; electronic transfer fee **0.25% + $0.25** withheld from the payout). Org/coach sees both amounts side-by-side and picks one.

For payments, Connect pays out **one payment campaign’s current net** at a time. Other campaigns and fundraising are not mixed into that transfer.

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
