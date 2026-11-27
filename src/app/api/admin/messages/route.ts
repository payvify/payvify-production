import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  query,
  queryOne,
  type ContactMessageRow,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { sendAdminReplyEmail } from "@/lib/mailer";
import { extractClientIp, sanitizePlainText } from "@/lib/security";

async function listMessagesOrdered(): Promise<{
  messages: ContactMessageRow[];
  unread_count: number;
}> {
  const [messages, unreadRow] = await Promise.all([
    query<ContactMessageRow>(
      `SELECT * FROM contact_messages
       ORDER BY CASE WHEN status = 'new' THEN 0 WHEN status = 'in_progress' THEN 1 ELSE 2 END,
                created_at DESC
       LIMIT 300`
    ),
    queryOne<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM contact_messages WHERE status = 'new'"
    ),
  ]);

  return { messages, unread_count: Number(unreadRow?.c ?? 0) };
}

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  return NextResponse.json(await listMessagesOrdered());
}

const UpdateTicketSchema = z.object({
  id: z.string().min(3),
  status: z.enum(["new", "in_progress", "replied", "archived"]).optional(),
  admin_notes: z.string().max(2000).optional(),
});

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = UpdateTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid ticket update payload." },
      { status: 400 }
    );
  }

  const existing = await queryOne<ContactMessageRow>(
    "SELECT * FROM contact_messages WHERE id = $1",
    [parsed.data.id]
  );

  if (!existing) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
  }

  const nextStatus = parsed.data.status ?? existing.status;
  const nextNotes =
    parsed.data.admin_notes !== undefined
      ? parsed.data.admin_notes.trim()
        ? sanitizePlainText(parsed.data.admin_notes, 2000)
        : null
      : existing.admin_notes;

  await execute(
    `UPDATE contact_messages
     SET status = $1, admin_notes = $2, updated_at = $3
     WHERE id = $4`,
    [nextStatus, nextNotes, new Date().toISOString(), existing.id]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "UPDATE_CONTACT_MESSAGE",
    target: existing.id,
    details: {
      previous_status: existing.status,
      next_status: nextStatus,
      notes_updated: parsed.data.admin_notes !== undefined,
    },
    ipAddress: extractClientIp(request.headers),
  });

  return NextResponse.json({
    updated: true,
    ...(await listMessagesOrdered()),
  });
}

const ReplyTicketSchema = z.object({
  id: z.string().min(3),
  reply_body: z.string().min(3).max(5000),
  admin_notes: z.string().max(2000).optional(),
});

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = ReplyTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid ticket id and reply body." },
      { status: 400 }
    );
  }

  const existing = await queryOne<ContactMessageRow>(
    "SELECT * FROM contact_messages WHERE id = $1",
    [parsed.data.id]
  );

  if (!existing) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
  }

  const cleanReply = sanitizePlainText(parsed.data.reply_body, 5000);
  const nextNotes =
    parsed.data.admin_notes !== undefined
      ? parsed.data.admin_notes.trim()
        ? sanitizePlainText(parsed.data.admin_notes, 2000)
        : null
      : existing.admin_notes;

  const delivery = await sendAdminReplyEmail(
    {
      id: existing.id,
      name: existing.name,
      email: existing.email,
      category: existing.category,
      subject: existing.subject,
      message: existing.message,
      created_at: existing.created_at,
    },
    cleanReply
  );

  const now = new Date().toISOString();
  await execute(
    `UPDATE contact_messages
     SET status = 'replied',
         reply_body = $1,
         replied_at = $2,
         replied_by = $3,
         admin_notes = $4,
         email_delivery_status = $5,
         updated_at = $6
     WHERE id = $7`,
    [
      cleanReply,
      now,
      guard.auth.user.username,
      nextNotes,
      delivery.status,
      now,
      existing.id,
    ]
  );

  const ip = extractClientIp(request.headers);
  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "REPLY_CONTACT_MESSAGE",
    target: existing.id,
    details: {
      recipient: existing.email,
      category: existing.category,
      email_delivery_status: delivery.status,
    },
    ipAddress: ip,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_CONTACT_REPLY_SENT",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Replied to ticket ${existing.id} (delivery=${delivery.status}).`,
  });

  return NextResponse.json({
    replied: true,
    email_delivery_status: delivery.status,
    ...(await listMessagesOrdered()),
  });
}

export async function DELETE(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim() || "";
  if (!id) {
    return NextResponse.json(
      { error: "Message id is required." },
      { status: 400 }
    );
  }

  await execute("DELETE FROM contact_messages WHERE id = $1", [id]);

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "DELETE_CONTACT_MESSAGE",
    target: id,
    details: { deleted_id: id },
    ipAddress: extractClientIp(request.headers),
  });

  return NextResponse.json({
    deleted: true,
    ...(await listMessagesOrdered()),
  });
}
