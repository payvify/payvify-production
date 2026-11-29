import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  execute,
  logSecurityEvent,
  type ContactMessageCategory,
} from "@/lib/db";
import { sendContactNotificationEmail } from "@/lib/mailer";
import {
  extractClientIp,
  generateId,
  sanitizePlainText,
  sha256Hex,
} from "@/lib/security";
import { deferTask } from "@/lib/defer";
import { notifyContactMessage } from "@/lib/telegram-notify";

const ContactSubmissionSchema = z.object({
  name: z
    .string()
    .min(2, "Please enter your name (at least 2 characters).")
    .max(100, "Name must be at most 100 characters."),
  email: z
    .string()
    .email("Please enter a valid email address.")
    .max(160, "Email must be at most 160 characters."),
  category: z.enum([
    "technical_support",
    "merchant_integration",
    "security_vulnerability",
    "privacy_gdpr",
    "business_partnership",
  ]),
  subject: z
    .string()
    .min(3, "Subject must be at least 3 characters.")
    .max(160, "Subject must be at most 160 characters."),
  message: z
    .string()
    .min(10, "Message must be at least 10 characters.")
    .max(4000, "Message must be at most 4,000 characters."),
  website_hp: z.string().max(300).optional(),
  elapsed_ms: z.number().min(0).max(86_400_000),
});

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const ipHash = sha256Hex(`payvify_contact_ip:${ip}`).slice(0, 32);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload.", code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  if (
    body &&
    typeof body === "object" &&
    "website_hp" in body &&
    typeof (body as { website_hp?: unknown }).website_hp === "string" &&
    (body as { website_hp: string }).website_hp.trim().length > 0
  ) {
    return NextResponse.json(
      {
        submitted: true,
        filtered: true,
        code: "HONEYPOT_DROPPED",
      },
      { status: 200 }
    );
  }

  const parsed = ContactSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid contact form fields.";
    return NextResponse.json(
      {
        error: firstIssue,
        code: "VALIDATION_ERROR",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  if (parsed.data.elapsed_ms < 2000) {
    return NextResponse.json(
      {
        error:
          "Submission arrived too quickly. Please review your message and submit again.",
        code: "FORM_SUBMITTED_TOO_FAST",
      },
      { status: 400 }
    );
  }

  const rl = await checkRateLimit(`contact_form:${ipHash}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error:
          "Too many contact messages from your network. Please wait 15 minutes before sending another inquiry.",
        code: "RATE_LIMITED",
      },
      { status: 429 }
    );
  }

  const id = generateId("msg");
  const now = new Date().toISOString();

  const cleanName = sanitizePlainText(parsed.data.name, 100);
  const cleanEmail = parsed.data.email.trim().toLowerCase();
  const cleanCategory: ContactMessageCategory = parsed.data.category;
  const cleanSubject = sanitizePlainText(parsed.data.subject, 160);
  const cleanMessage = sanitizePlainText(parsed.data.message, 4000);

  await execute(
    `INSERT INTO contact_messages (
      id, name, email, category, subject, message, status,
      admin_notes, reply_body, replied_at, replied_by,
      email_delivery_status, ip_hash, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'new', NULL, NULL, NULL, NULL, 'pending', $7, $8, $9)`,
    [
      id,
      cleanName,
      cleanEmail,
      cleanCategory,
      cleanSubject,
      cleanMessage,
      ipHash,
      now,
      now,
    ]
  );

  const delivery = await sendContactNotificationEmail({
    id,
    name: cleanName,
    email: cleanEmail,
    category: cleanCategory,
    subject: cleanSubject,
    message: cleanMessage,
    created_at: now,
  });

  deferTask("notify-contact-message", () =>
    notifyContactMessage({
      id,
      name: cleanName,
      email: cleanEmail,
      category: cleanCategory,
      subject: cleanSubject,
      message: cleanMessage,
      createdAt: now,
    })
  );

  await execute(
    "UPDATE contact_messages SET email_delivery_status = $1, updated_at = $2 WHERE id = $3",
    [delivery.status, new Date().toISOString(), id]
  );

  await logSecurityEvent({
    eventType: "CONTACT_MESSAGE_RECEIVED",
    ipAddress: ipHash,
    userAgent: request.headers.get("user-agent"),
    severity:
      cleanCategory === "security_vulnerability" ? "warning" : "info",
    details: `Received contact inquiry ${id} (${cleanCategory}, email_delivery=${delivery.status}).`,
  });

  return NextResponse.json(
    {
      submitted: true,
      filtered: false,
      id,
      email_delivery_status: delivery.status,
    },
    { status: 201 }
  );
}
