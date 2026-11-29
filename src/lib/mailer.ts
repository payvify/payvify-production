import { getRuntimeConfig } from "./runtime-config";

export interface ContactEmailRecord {
  id: string;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  created_at: string;
}

export interface EmailDeliveryResult {
  status: "sent" | "skipped_no_api_key" | "failed";
  providerId?: string;
  error?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function getMailConfig() {
  const cfg = await getRuntimeConfig();
  return {
    apiKey: cfg.resendApiKey,
    fromEmail: cfg.contactFromEmail || "Payvify Support <noreply@payvify.io>",
    toEmail: cfg.contactToEmail || "support@payvify.io",
  };
}

/**
 * Dispatches a structured contact notification to CONTACT_TO_EMAIL via Resend HTTPS API.
 * Gracefully returns `{ status: 'skipped_no_api_key' }` when RESEND_API_KEY is unset.
 */
export async function sendContactNotificationEmail(
  msg: ContactEmailRecord
): Promise<EmailDeliveryResult> {
  const { apiKey, fromEmail, toEmail } = await getMailConfig();
  if (!apiKey) {
    return { status: "skipped_no_api_key" };
  }

  const textBody = [
    `New Payvify.io Contact Submission (${msg.id})`,
    `--------------------------------------------------`,
    `Department: ${msg.category}`,
    `From: ${msg.name} <${msg.email}>`,
    `Subject: ${msg.subject}`,
    `Submitted At: ${msg.created_at}`,
    ``,
    `Message:`,
    msg.message,
  ].join("\n");

  const htmlBody = `<!doctype html>
<html>
  <body style="font-family:system-ui,-apple-system,sans-serif;background:#0b101b;color:#f1f5f9;padding:24px;">
    <div style="max-width:600px;margin:0 auto;background:#111827;border:1px solid #1e293b;border-radius:12px;padding:24px;">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#34d399;font-weight:700;margin-bottom:8px;">Payvify Contact Desk &middot; ${escapeHtml(msg.category)}</div>
      <h2 style="margin:0 0 16px;font-size:18px;color:#ffffff;">${escapeHtml(msg.subject)}</h2>
      <p style="margin:0 0 8px;font-size:13px;color:#cbd5e1;"><strong>Sender:</strong> ${escapeHtml(msg.name)} &lt;${escapeHtml(msg.email)}&gt;</p>
      <p style="margin:0 0 16px;font-size:12px;color:#94a3b8;"><strong>Ticket ID:</strong> ${escapeHtml(msg.id)} &middot; ${escapeHtml(msg.created_at)}</p>
      <div style="background:#07090e;border:1px solid #1e293b;border-radius:8px;padding:16px;font-size:14px;line-height:1.6;color:#e2e8f0;white-space:pre-wrap;">${escapeHtml(msg.message)}</div>
    </div>
  </body>
</html>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        reply_to: msg.email,
        subject: `[Payvify ${msg.category}] ${msg.subject}`,
        text: textBody,
        html: htmlBody,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "HTTP error");
      return { status: "failed", error: errText.slice(0, 300) };
    }

    const data = (await res.json()) as { id?: string };
    return { status: "sent", providerId: data.id };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

/**
 * Sends a direct Super Admin ticket reply to the original sender via Resend HTTPS API.
 * Gracefully returns `{ status: 'skipped_no_api_key' }` when RESEND_API_KEY is unset.
 */
export async function sendAdminReplyEmail(
  msg: ContactEmailRecord,
  replyBody: string
): Promise<EmailDeliveryResult> {
  const { apiKey, fromEmail, toEmail } = await getMailConfig();
  if (!apiKey) {
    return { status: "skipped_no_api_key" };
  }

  const subjectLine = msg.subject.toLowerCase().startsWith("re:")
    ? msg.subject
    : `Re: ${msg.subject}`;

  const textBody = [
    `Hello ${msg.name},`,
    ``,
    replyBody.trim(),
    ``,
    `---`,
    `Payvify Support & Engineering Desk (Ticket ${msg.id})`,
    `Original Inquiry: ${msg.subject}`,
  ].join("\n");

  const htmlBody = `<!doctype html>
<html>
  <body style="font-family:system-ui,-apple-system,sans-serif;background:#0b101b;color:#f1f5f9;padding:24px;">
    <div style="max-width:600px;margin:0 auto;background:#111827;border:1px solid #1e293b;border-radius:12px;padding:24px;">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#34d399;font-weight:700;margin-bottom:12px;">Payvify.io Official Response</div>
      <p style="margin:0 0 12px;font-size:14px;color:#f8fafc;">Hello ${escapeHtml(msg.name)},</p>
      <div style="font-size:14px;line-height:1.65;color:#e2e8f0;white-space:pre-wrap;margin-bottom:20px;">${escapeHtml(replyBody.trim())}</div>
      <div style="border-top:1px solid #1e293b;padding-top:12px;font-size:12px;color:#94a3b8;">
        Ticket Reference: ${escapeHtml(msg.id)} &middot; Original Subject: ${escapeHtml(msg.subject)}
      </div>
    </div>
  </body>
</html>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [msg.email],
        reply_to: toEmail,
        subject: subjectLine,
        text: textBody,
        html: htmlBody,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "HTTP error");
      return { status: "failed", error: errText.slice(0, 300) };
    }

    const data = (await res.json()) as { id?: string };
    return { status: "sent", providerId: data.id };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

/**
 * Live diagnostic email test triggered from `/admin?tab=integrations`.
 */
export async function sendTestAdminEmail(
  recipientOverride?: string
): Promise<EmailDeliveryResult> {
  const { apiKey, fromEmail, toEmail } = await getMailConfig();
  if (!apiKey) {
    return {
      status: "skipped_no_api_key",
      error: "RESEND_API_KEY is not configured in the Encrypted Vault or environment.",
    };
  }

  const target = (recipientOverride || "").trim() || toEmail;
  const nowIso = new Date().toISOString();

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [target],
        subject: "[Payvify Admin Vault] Resend Delivery Diagnostic",
        text: `Payvify Resend API integration verified at ${nowIso}.\nFrom: ${fromEmail}\nRecipient: ${target}`,
        html: `<div style="font-family:system-ui,sans-serif;background:#0b101b;color:#f1f5f9;padding:24px;border-radius:12px;">
          <h2 style="color:#34d399;margin:0 0 12px;">Payvify Resend Vault Diagnostic</h2>
          <p style="margin:0 0 8px;color:#cbd5e1;">Encrypted Supabase Vault delivery test succeeded.</p>
          <p style="margin:0;font-size:12px;color:#94a3b8;">Timestamp: ${escapeHtml(nowIso)} &middot; Sender: ${escapeHtml(fromEmail)}</p>
        </div>`,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => `HTTP ${res.status}`);
      return {
        status: "failed",
        error: `Resend HTTP ${res.status}: ${errText.slice(0, 260)}`,
      };
    }

    const data = (await res.json()) as { id?: string };
    return { status: "sent", providerId: data.id };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "Resend network connection failed.",
    };
  }
}

/**
 * Sends one email to one person through Resend, from the configured sender,
 * with replies going to the support inbox. Never throws.
 */
export async function sendTransactionalEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Resend tag value: letters, digits, "_" and "-" only. */
  category: string;
  /**
   * Resend remembers the key for 24 hours: a repeat with the same key and body
   * answers with the first email instead of sending a second one.
   */
  idempotencyKey?: string;
}): Promise<EmailDeliveryResult> {
  const { apiKey, fromEmail, toEmail } = await getMailConfig();
  if (!apiKey) {
    return { status: "skipped_no_api_key" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey
          ? { "Idempotency-Key": input.idempotencyKey.slice(0, 256) }
          : {}),
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [input.to],
        reply_to: toEmail,
        subject: input.subject,
        text: input.text,
        html: input.html,
        tags: [{ name: "category", value: input.category.replace(/[^A-Za-z0-9_-]/g, "_") }],
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        status: "failed",
        error: `Resend HTTP ${res.status}: ${errText.slice(0, 260)}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { status: "sent", providerId: data.id };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "Resend network connection failed.",
    };
  }
}
