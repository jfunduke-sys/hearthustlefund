import { formatDisplayDate } from "@heart-and-hustle/shared";

const APP_NAME = "Heart & Hustle";

/** Shown in approval emails for questions / walkthroughs. */
export const ORGANIZER_SUPPORT_CONTACT = {
  name: "Jason Fundukian",
  email: "jason.fundukian@hearthustlefund.com",
  phoneDisplay: "708-845-0885",
  phoneTel: "+17088450885",
} as const;

function supportContactBlock() {
  return `Questions or need a quick walkthrough?
Email ${ORGANIZER_SUPPORT_CONTACT.email}
Call or text ${ORGANIZER_SUPPORT_CONTACT.phoneDisplay}`;
}

function appBaseUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
    "https://www.hearthustlefund.com"
  );
}

export type FundraiserLaunchEmailInput = {
  code: string;
  coachEmail: string;
  schoolName?: string | null;
  activityName?: string | null;
  startDate?: string | null;
  endDate?: string | null;
};

export function buildFundraiserLaunchEmail(input: FundraiserLaunchEmailInput): {
  subject: string;
  text: string;
} {
  const webBase = appBaseUrl();
  const appStoreUrl =
    process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim() ||
    "[iPhone App Store link]";
  const playStoreUrl =
    process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim() ||
    "[Android Google Play link]";
  const coachLoginUrl = `${webBase}/coach/login`;
  const dashboardUrl = `${webBase}/coach/dashboard`;
  const schoolLine = input.schoolName?.trim()
    ? `School: ${input.schoolName.trim()}\n`
    : "";
  const activityLine = input.activityName?.trim()
    ? `Program/Activity: ${input.activityName.trim()}\n`
    : "";
  const dateLine =
    input.startDate && input.endDate
      ? `Fundraiser dates: ${formatDisplayDate(input.startDate)} to ${formatDisplayDate(input.endDate)}\n`
      : "";

  const subject = `${APP_NAME} — you're approved. Your setup code is inside`;
  const text = `Hello,

Your fundraiser is approved.

${schoolLine}${activityLine}${dateLine}Setup code: ${input.code}
(Use with this Organizer email only: ${input.coachEmail})

What to do next

1) First-time login (desktop)
${coachLoginUrl}
→ "Start with my code" → same email as above + code → create your password.

2) Finish campaign setup on desktop
Confirm details, goals, and dates, then activate so your participant join code is ready. Your dashboard: ${dashboardUrl}

3) Tell participants how to join
On the dashboard, open "Invite message for participants" → Copy full message → send it (text, email, or team channel). It has app links and the team join code.
   • Optional: Add yourself as a participant — use the same Organizer email + password in the app if you want your own donation link on the roster. Do not use the team join code for Organizer login.

4) Teams/Groups (optional)
On Organizer Dashboard → Teams / groups for this campaign, use the toggle to turn this on or leave it off for one combined roster. When it is on: set how many groups you need, name each group, assign every participant to a group, and pick one group manager per group (they must have joined this campaign in the app first). Managers get a Teams tab in the app for their group scoreboard.

5) While the campaign runs
Desktop dashboard for totals, roster, and exports. Mobile app for what participants use day to day.

When you are ready, open your organizer dashboard → Get payout → pick Check (2–3 days, no electronic fee) or Bank transfer (fee taken from the payout). You can export donation history anytime.

Links
Organizer login: ${coachLoginUrl}
Dashboard: ${dashboardUrl}
iPhone: ${appStoreUrl}
Android: ${playStoreUrl}

${supportContactBlock()}
`;

  return { subject, text };
}

/** Full pasteable draft including Subject line (admin copy modal). */
export function formatFundraiserLaunchEmailDraft(
  input: FundraiserLaunchEmailInput
): string {
  const { subject, text } = buildFundraiserLaunchEmail(input);
  return `Subject: ${subject}\n\n${text}`;
}

export type PaymentLaunchEmailInput = {
  code: string;
  email: string;
  organizationName: string;
  programName?: string | null;
  adminName?: string | null;
};

export function buildPaymentLaunchEmail(input: PaymentLaunchEmailInput): {
  subject: string;
  text: string;
} {
  const webBase = appBaseUrl();
  const loginUrl = `${webBase}/coach/login?next=/org/activate`;
  const activateUrl = `${webBase}/org/activate`;
  const paymentsUrl = `${webBase}/org/payments`;
  const programLine = input.programName?.trim()
    ? `Program: ${input.programName.trim()}\n`
    : "";
  const first =
    input.adminName?.trim().split(/\s+/)[0] ||
    "";

  const organizerUrl = `${webBase}/organizer`;
  const requestFundraiserUrl = `${webBase}/request-fundraiser`;

  const subject = `${APP_NAME} — your school organization account is approved`;
  const text = `Hello${first ? ` ${first}` : ""},

Your school organization account is approved. You are the Main Organizer for payment collection.

Organization: ${input.organizationName}
${programLine}Setup code: ${input.code}
(Use with this email only: ${input.email})

Your code starts with PP- (not HH-). HH- codes are for fundraisers only and are issued separately after a fundraiser request is approved.

What to do next

1) Open Organizer login
${loginUrl}
Choose “Start with my code.”

2) Enter this email + your PP- code
Create a password (or sign in if you already have one). That activates your school account and opens the organizer dashboard.

Alternate (if already signed in): ${activateUrl}

3) Start payment collection (anytime)
Create a payment campaign (field trip, team dues, banquet, etc.), share pay links / QR, invite co-organizers, and request payouts from the payments tools.

4) Request a fundraiser when needed
Fundraising uses a separate agreement and HH code. From your dashboard, use Account → Request a fundraiser (or ${requestFundraiserUrl}). Heart & Hustle reviews each fundraiser request.

Links
Organizer login (Start with my code): ${loginUrl}
Organizer dashboard: ${organizerUrl}
Payments: ${paymentsUrl}

${supportContactBlock()}
`;

  return { subject, text };
}

export function formatPaymentLaunchEmailDraft(
  input: PaymentLaunchEmailInput
): string {
  const { subject, text } = buildPaymentLaunchEmail(input);
  return `Subject: ${subject}\n\n${text}`;
}

export type PaymentCampaignCoOrganizerInviteEmailInput = {
  inviteeEmail: string;
  /** Absolute accept-invite URL. */
  inviteUrl: string;
  /** Path only, e.g. /org/join/TOKEN — used for login ?next= */
  invitePath: string;
  campaignTitle: string;
  organizationName: string;
  programName?: string | null;
  invitedByEmail?: string | null;
};

/** Email sent when an account admin shares a payment campaign with a coach/teacher/staff. */
export function buildPaymentCampaignCoOrganizerInviteEmail(
  input: PaymentCampaignCoOrganizerInviteEmailInput
): { subject: string; text: string } {
  const webBase = appBaseUrl();
  const loginUrl = `${webBase}/coach/login?next=${encodeURIComponent(
    input.invitePath
  )}`;
  const programLine = input.programName?.trim()
    ? `Program: ${input.programName.trim()}\n`
    : "";
  const invitedByLine = input.invitedByEmail?.trim()
    ? `Invited by: ${input.invitedByEmail.trim()}\n`
    : "";

  const subject = `${APP_NAME} — you're invited as a co-organizer (${input.campaignTitle})`;
  const text = `Hello,

You've been invited to help collect payments for a campaign on Heart & Hustle.

Organization: ${input.organizationName}
${programLine}Campaign: ${input.campaignTitle}
${invitedByLine}
This is for invoices, dues, and payment requests — not charitable fundraising. You will only have access to this campaign (not every campaign on the account).

What to do next

1) Use this email address
Sign in with the same email this invite was sent to: ${input.inviteeEmail}

2) Accept the invite
${input.inviteUrl}
If you're not signed in yet, open Organizer login first:
${loginUrl}
Then open the invite link above and choose Accept invite.

3) Create pay links
On the payments dashboard, open this campaign and create payment links / QR flyers for parents or payers.

You cannot set up bank transfer, request payouts, or close campaigns — only the account admin can do those.

${supportContactBlock()}
`;

  return { subject, text };
}
