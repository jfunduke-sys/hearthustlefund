import { createAdminClient } from "@/lib/supabase/admin";
import { participantEmailCopiesEnabled } from "@/lib/participant-account";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import { getSiteUrl } from "@/lib/site-config";
import { appStoreEmailHtml, appStoreEmailText } from "@/lib/app-store-email";

async function recipientForUser(userId: string | null | undefined): Promise<{
  email: string;
  name: string;
} | null> {
  if (!userId) return null;
  if (!(await participantEmailCopiesEnabled(userId))) return null;
  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(userId);
  const email = data.user?.email?.trim().toLowerCase() || "";
  if (!email) return null;
  const meta = (data.user?.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    "there";
  return { email, name };
}

export async function maybeSendPaymentJoinCopy(input: {
  userId?: string | null;
  campaignTitle: string;
  organizationName: string;
  payToken: string;
  isEvent: boolean;
}): Promise<void> {
  const recipient = await recipientForUser(input.userId);
  if (!recipient) return;
  const site = getSiteUrl().replace(/\/$/, "");
  const payUrl = `${site}/pay/${input.payToken}`;
  const kindLabel = input.isEvent ? "event" : "payment campaign";
  await sendTransactionalEmail({
    to: recipient.email,
    subject: `Your ${kindLabel} link for ${input.campaignTitle}`,
    text: `Hi ${recipient.name},\n\nYou joined ${input.campaignTitle} from ${input.organizationName}.\n${payUrl}\n\n${appStoreEmailText()}`,
    html: `<p>Hi ${recipient.name},</p><p>You joined <strong>${input.campaignTitle}</strong> from ${input.organizationName}.</p><p><a href="${payUrl}">Open your ${kindLabel} link</a></p>${appStoreEmailHtml()}`,
  });
}

export async function maybeSendFundraiserJoinCopy(input: {
  userId?: string | null;
  teamName: string;
  schoolName: string;
  donateToken: string;
}): Promise<void> {
  const recipient = await recipientForUser(input.userId);
  if (!recipient) return;
  const site = getSiteUrl().replace(/\/$/, "");
  const donateUrl = `${site}/donate/${input.donateToken}`;
  await sendTransactionalEmail({
    to: recipient.email,
    subject: `Your fundraiser link for ${input.teamName}`,
    text: `Hi ${recipient.name},\n\nYou joined ${input.teamName} (${input.schoolName}).\n${donateUrl}\n\n${appStoreEmailText()}`,
    html: `<p>Hi ${recipient.name},</p><p>You joined <strong>${input.teamName}</strong> (${input.schoolName}).</p><p><a href="${donateUrl}">Open your donation link</a></p>${appStoreEmailHtml()}`,
  });
}

export async function maybeSendAdmitCopy(input: {
  userId?: string | null;
  eventTitle: string;
  admitCode: string;
}): Promise<void> {
  const recipient = await recipientForUser(input.userId);
  if (!recipient) return;
  const site = getSiteUrl().replace(/\/$/, "");
  const admitUrl = `${site}/admit/${encodeURIComponent(input.admitCode)}`;
  await sendTransactionalEmail({
    to: recipient.email,
    subject: `Your admit code for ${input.eventTitle}`,
    text: `Hi ${recipient.name},\n\nYour admit code for ${input.eventTitle}: ${input.admitCode}\n${admitUrl}\n\n${appStoreEmailText()}`,
    html: `<p>Hi ${recipient.name},</p><p>Your admit code for <strong>${input.eventTitle}</strong>:</p><p><strong>${input.admitCode}</strong></p><p><a href="${admitUrl}">Open your ticket</a></p>${appStoreEmailHtml()}`,
  });
}
