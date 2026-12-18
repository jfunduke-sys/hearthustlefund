# Approval emails (Resend + no-reply@hearthustlefund.com)

Fundraiser and payment-collection approvals send instructions from
`no-reply@hearthustlefund.com` via **Resend** (matches your Google Admin
mailbox / alias).

Sending (app → organizer) uses Resend. Receiving at `no-reply@` is already
handled in Google Admin if that address exists.

## 1. Google Admin (you already have this)

`no-reply@hearthustlefund.com` in Google Admin is enough for the **from**
address identity. You do not need to recreate it for Resend.

Optional: set a **Reply-To** to a mailbox you actually read (your Workspace
user, or a `support@` group). Otherwise replies to approval emails may go to
`no-reply@` and get ignored. In Railway you can set:

`TRANSACTIONAL_EMAIL_REPLY_TO=you@hearthustlefund.com`

## 2. Sending via Resend (required for the app)

Google Admin does **not** send the approval emails — Resend does, using the
same domain.

1. Create an account at [resend.com](https://resend.com).
2. **Domains → Add** `hearthustlefund.com`.
3. Add the DNS records Resend shows (SPF, DKIM, and usually DMARC).
4. Wait until the domain shows **Verified**.
5. **API Keys → Create** → copy the key.
6. In Railway (production) set:
   - `RESEND_API_KEY=re_…`
   - optional: `TRANSACTIONAL_EMAIL_FROM=Heart & Hustle <no-reply@hearthustlefund.com>`
   - optional: `TRANSACTIONAL_EMAIL_REPLY_TO=…` (monitored inbox)
7. Redeploy.

Until the domain is verified, Resend will reject `from: no-reply@…`.

## 3. What the app does

On **Approve** (fundraiser or payment collection), the server emails the
organizer with the setup code and steps from `no-reply@hearthustlefund.com`.
The SuperAdmin modal still shows a copyable draft if send fails or
`RESEND_API_KEY` is missing.

When a new intake request is submitted (fundraiser, organization registration,
or standalone payment-collection), the server also emails SuperAdmin with a
parseable `[H&H Intake]` alert. The recipient defaults to
`jason.fundukian@hearthustlefund.com` and can be overridden with
`SUPERADMIN_INTAKE_NOTIFY_EMAIL`. The SuperAdmin link uses
`NEXT_PUBLIC_APP_URL`. A send or duplicate-lookup failure is logged and does
not block the customer's submission. If lookup fails, the alert still sends
with `Duplicate / Risk Flags: lookup failed — review in SuperAdmin`.
