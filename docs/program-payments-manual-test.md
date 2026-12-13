# Manual test — program payments + donate QR

Run SQL `apps/web/supabase/migrations/add_program_bills.sql` then `apps/web/supabase/migrations/add_payment_accounts.sql` in the Supabase SQL editor before these steps.

Path split: `/start` chooses fundraising vs payment collection. Payments use `/request-payments`, SuperAdmin **Payment collection** tab (PP- code), `/org/activate`, then `/org/payments`. Account admin invites co-organizers via `/org/join/[token]`. Fundraising stays on `/request-fundraiser` and `/coach/dashboard`.

Also run `apps/web/supabase/migrations/add_payment_campaigns.sql`.

Payment campaigns: create campaign → create pay links under it → parents pay → org admin Connect Stripe → **Payout** moves that campaign’s **current net** only. **Campaign total** stays lifetime. Closing a campaign freezes new links; reopen if needed. Fundraising has no payout button (H&H ops).

## Fundraising QR (existing product)

1. Open a live donate page (`/donate/[token]`).
2. Confirm QR PNG loads, download works, print flyer opens.
3. Scan the QR: it must open the same donate URL (token only, no student email/phone).
4. Complete a **test-mode** donation. Optional Support still appears. Receipt/copy still says donation.

## Team payments (second product)

1. Organizer dashboard → **Team payments**.
2. Leave sales-tax box unchecked → create must fail with org-responsibility copy.
3. Check the box. Create a payment request. Pay link copied.
4. Open `/pay/[token]`. Copy must say **not a donation**. No Heart & Hustle Support checkbox.
5. Cover fee with card: charged amount = stated + 3.9% + $0.30.
6. Complete Stripe Checkout (test card). Thank-you page says payment received, not donation.
7. Webhook or thank-you recorder inserts `program_payments` (not `donations`).
8. Organizer list shows paid. Dashboard donation totals must **not** include this payment.
9. Create team dues for roster (needs at least one participant). One bill per player.
10. Cancel an unpaid bill; pay page shows closed.

## Isolations that must hold

- Public nav still How it works / Organizer login / Request fundraiser (no Payment Collection).
- Program checkout metadata `hh_product=program_payment`.
- SuperAdmin Illinois FSA is not generated for a dues bill.
- No live Stripe Connect account is created.
