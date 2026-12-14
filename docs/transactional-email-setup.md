# Approval emails (Resend + support@hearthustlefund.com)

Fundraiser and payment-collection approvals send instructions from
`support@hearthustlefund.com` via **Resend**. Replies go to the same address
(so they land in your support inbox).

Sending (app → organizer) and receiving (people → support@) are set up separately.

## 1. Receiving mail at support@ (Gmail / Google)

**If Heart & Hustle uses Google Workspace for `hearthustlefund.com`:**

1. Admin console → **Directory → Users** (or **Groups**).
2. Create user `support@hearthustlefund.com`, **or** a group with that address
   and add your personal Workspace user as a member.
3. Sign in to Gmail as that user/group, or enable “Send mail as” / group routing
   so you see support mail in the inbox you already use.

**If the domain is only on personal Gmail (no Workspace):**

1. Prefer Google Workspace for a real `support@` mailbox.
2. Or use your DNS host to **forward** `support@hearthustlefund.com` → your
   personal Gmail, then in Gmail: **Settings → Accounts → Send mail as** and
   add `support@…` (follow Google’s verification). Forwarding alone does not
   let the *app* send as support@ — that still needs Resend (below).

## 2. Sending mail as support@ (Resend — required for the app)

1. Create an account at [resend.com](https://resend.com).
2. **Domains → Add** `hearthustlefund.com`.
3. Add the DNS records Resend shows (SPF, DKIM, and usually DMARC).
4. Wait until the domain shows **Verified**.
5. **API Keys → Create** → copy the key.
6. In Railway (production) set:
   - `RESEND_API_KEY=re_…`
   - optional: `TRANSACTIONAL_EMAIL_FROM=Heart & Hustle <support@hearthustlefund.com>`
7. Redeploy.

Until the domain is verified, Resend will reject `from: support@…`. You can
test with Resend’s onboarding address only in their sandbox rules; production
approvals need the verified domain.

## 3. What the app does

On **Approve** (fundraiser or payment collection), the server emails the
organizer with the setup code and steps. The SuperAdmin modal still shows a
copyable draft if send fails or `RESEND_API_KEY` is missing.
