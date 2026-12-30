import { Resend } from "resend";

const FROM =
  process.env.TRANSACTIONAL_EMAIL_FROM?.trim() ||
  "Heart & Hustle <no-reply@hearthustlefund.com>";

const REPLY_TO =
  process.env.TRANSACTIONAL_EMAIL_REPLY_TO?.trim() ||
  "jason.fundukian@hearthustlefund.com";

export type SendEmailResult =
  | { ok: true; id: string }
  | { ok: false; error: string; skipped?: boolean };

/**
 * Sends transactional email via Resend (plain text, optional HTML).
 * Returns skipped if RESEND_API_KEY is not configured (dev / pre-setup).
 */
export async function sendTransactionalEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}): Promise<SendEmailResult> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) {
    return {
      ok: false,
      skipped: true,
      error: "RESEND_API_KEY is not set. Copy the email draft and send manually.",
    };
  }

  const to = input.to.trim().toLowerCase();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { ok: false, error: "Invalid recipient email." };
  }

  try {
    const resend = new Resend(key);
    const html = input.html?.trim();
    const send = () => resend.emails.send({
      from: FROM,
      to: [to],
      subject: input.subject,
      text: input.text,
      ...(html ? { html } : {}),
      replyTo: input.replyTo?.trim() || REPLY_TO,
    });
    let { data, error } = await send();
    // Resend rejects bursts over its per-second limit. Those were not sent, so retry.
    for (let attempt = 1; attempt <= 3 && error?.name === "rate_limit_exceeded"; attempt++) {
      await new Promise((r) => setTimeout(r, 600 * attempt + Math.random() * 600));
      ({ data, error } = await send());
    }
    if (error) {
      console.error("[email]", error.name, error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true, id: data?.id ?? "sent" };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Email send failed.",
    };
  }
}
