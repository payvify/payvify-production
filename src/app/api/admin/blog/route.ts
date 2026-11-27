import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  query,
  queryOne,
  withTransaction,
  type BlogPostRow,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { generateId, extractClientIp } from "@/lib/security";

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const posts = await query<BlogPostRow>(
    "SELECT * FROM blog_posts ORDER BY published_at DESC"
  );

  return NextResponse.json({ posts });
}

function isValidJsonArray(val: string): boolean {
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed);
  } catch {
    return false;
  }
}

const BlogArticleSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(5).max(200),
  slug: z
    .string()
    .min(3)
    .max(160)
    .regex(
      /^[a-z0-9-]+$/,
      "Slug must contain only lowercase letters, numbers, and hyphens"
    ),
  excerpt: z.string().max(600).optional().nullable(),
  meta_title: z.string().min(5).max(160),
  meta_description: z.string().min(10).max(320),
  canonical_url: z.string().max(300).optional().nullable(),
  focus_keyword: z.string().min(2).max(120),
  category: z.string().min(2).max(80),
  tags_json: z
    .string()
    .refine(isValidJsonArray, "tags_json must be a JSON array")
    .optional()
    .default("[]"),
  key_takeaways_json: z
    .string()
    .refine(isValidJsonArray, "key_takeaways_json must be a JSON array")
    .optional()
    .default("[]"),
  faq_json: z
    .string()
    .refine(
      isValidJsonArray,
      "faq_json must be a valid JSON array of { question, answer } objects"
    ),
  sources_json: z
    .string()
    .refine(
      isValidJsonArray,
      "sources_json must be a valid JSON array of { label, url } objects"
    )
    .optional()
    .default("[]"),
  author_name: z.string().min(2).max(80),
  author_role: z.string().min(2).max(120),
  author_bio: z.string().max(800).optional().nullable(),
  reviewer_name: z.string().min(2).max(120),
  reviewer_role: z.string().max(120).optional().nullable(),
  last_reviewed_at: z.string().max(64).optional().nullable(),
  reading_time: z.number().int().min(1).max(60).optional(),
  reading_time_min: z.number().int().min(1).max(60).optional(),
  schema_type: z
    .enum(["TechArticle", "Article", "HowTo"])
    .optional()
    .default("TechArticle"),
  featured: z.boolean().optional().default(false),
  content: z.string().min(50),
  is_published: z.boolean().optional(),
  publish_status: z.enum(["published", "scheduled", "draft"]).optional(),
  scheduled_for: z.string().max(64).optional().nullable(),
});

function resolvePublishFields(data: z.infer<typeof BlogArticleSchema>): {
  publishStatus: "published" | "scheduled" | "draft";
  scheduledFor: string | null;
  isPublishedInt: number;
} {
  const publishStatus: "published" | "scheduled" | "draft" =
    data.publish_status ?? (data.is_published === false ? "draft" : "published");

  if (publishStatus === "scheduled") {
    const iso = data.scheduled_for?.trim()
      ? new Date(data.scheduled_for).toISOString()
      : new Date(Date.now() + 86_400_000).toISOString();
    return {
      publishStatus: "scheduled",
      scheduledFor: iso,
      isPublishedInt: 1,
    };
  }

  if (publishStatus === "draft") {
    return {
      publishStatus: "draft",
      scheduledFor: null,
      isPublishedInt: 0,
    };
  }

  return {
    publishStatus: "published",
    scheduledFor: null,
    isPublishedInt: 1,
  };
}

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BlogArticleSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid blog post fields.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const existingSlug = await queryOne<{ id: string }>(
    "SELECT id FROM blog_posts WHERE slug = $1",
    [parsed.data.slug]
  );
  if (existingSlug) {
    return NextResponse.json(
      { error: "An article with this slug already exists." },
      { status: 409 }
    );
  }

  const id = generateId("blog");
  const now = new Date().toISOString();
  const ip = extractClientIp(request.headers);
  const readTime =
    parsed.data.reading_time_min ?? parsed.data.reading_time ?? 10;
  const pub = resolvePublishFields(parsed.data);

  await execute(
    `INSERT INTO blog_posts (
      id, title, slug, excerpt, meta_title, meta_description, canonical_url,
      focus_keyword, category, tags_json, key_takeaways_json, faq_json, sources_json,
      author_name, author_role, author_bio, reviewer_name, reviewer_role,
      last_reviewed_at, reading_time, reading_time_min, schema_type, featured,
      content, is_published, publish_status, scheduled_for, published_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11, $12, $13,
      $14, $15, $16, $17, $18,
      $19, $20, $21, $22, $23,
      $24, $25, $26, $27, $28, $29
    )`,
    [
      id,
      parsed.data.title.trim(),
      parsed.data.slug.trim(),
      parsed.data.excerpt?.trim() || parsed.data.meta_description.trim(),
      parsed.data.meta_title.trim(),
      parsed.data.meta_description.trim(),
      parsed.data.canonical_url?.trim() || null,
      parsed.data.focus_keyword.trim(),
      parsed.data.category.trim(),
      parsed.data.tags_json,
      parsed.data.key_takeaways_json,
      parsed.data.faq_json,
      parsed.data.sources_json,
      parsed.data.author_name.trim(),
      parsed.data.author_role.trim(),
      parsed.data.author_bio?.trim() || null,
      parsed.data.reviewer_name.trim(),
      parsed.data.reviewer_role?.trim() || "Technical Security Reviewer",
      parsed.data.last_reviewed_at?.trim() || now,
      readTime,
      readTime,
      parsed.data.schema_type,
      parsed.data.featured ? 1 : 0,
      parsed.data.content,
      pub.isPublishedInt,
      pub.publishStatus,
      pub.scheduledFor,
      pub.scheduledFor || now,
      now,
    ]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "UPDATE_BLOG",
    target: `/blog/${parsed.data.slug.trim()}`,
    details: {
      operation: "create",
      id,
      title: parsed.data.title.trim(),
      schema_type: parsed.data.schema_type,
      publish_status: pub.publishStatus,
      scheduled_for: pub.scheduledFor,
    },
    ipAddress: ip,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_BLOG_CREATED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Created blog post "${parsed.data.title}" (${pub.publishStatus}).`,
  });

  const posts = await query<BlogPostRow>(
    "SELECT * FROM blog_posts ORDER BY published_at DESC"
  );

  return NextResponse.json(
    {
      id,
      created: true,
      posts,
    },
    { status: 201 }
  );
}

export async function PUT(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BlogArticleSchema.safeParse(body);
  if (!parsed.success || !parsed.data.id) {
    const firstIssue = !parsed.success
      ? Object.values(parsed.error.flatten().fieldErrors).flat()[0]
      : "Article id is required";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const duplicateSlug = await queryOne<{ id: string }>(
    "SELECT id FROM blog_posts WHERE slug = $1 AND id != $2",
    [parsed.data.slug, parsed.data.id]
  );

  if (duplicateSlug) {
    return NextResponse.json(
      { error: "Another article already uses this slug." },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const ip = extractClientIp(request.headers);
  const readTime =
    parsed.data.reading_time_min ?? parsed.data.reading_time ?? 10;
  const pub = resolvePublishFields(parsed.data);

  await execute(
    `UPDATE blog_posts
     SET title = $1, slug = $2, excerpt = $3, meta_title = $4, meta_description = $5,
         canonical_url = $6, focus_keyword = $7, category = $8, tags_json = $9,
         key_takeaways_json = $10, faq_json = $11, sources_json = $12,
         author_name = $13, author_role = $14, author_bio = $15,
         reviewer_name = $16, reviewer_role = $17, last_reviewed_at = $18,
         reading_time = $19, reading_time_min = $20, schema_type = $21,
         featured = $22, content = $23, is_published = $24,
         publish_status = $25, scheduled_for = $26, updated_at = $27
     WHERE id = $28`,
    [
      parsed.data.title.trim(),
      parsed.data.slug.trim(),
      parsed.data.excerpt?.trim() || parsed.data.meta_description.trim(),
      parsed.data.meta_title.trim(),
      parsed.data.meta_description.trim(),
      parsed.data.canonical_url?.trim() || null,
      parsed.data.focus_keyword.trim(),
      parsed.data.category.trim(),
      parsed.data.tags_json,
      parsed.data.key_takeaways_json,
      parsed.data.faq_json,
      parsed.data.sources_json,
      parsed.data.author_name.trim(),
      parsed.data.author_role.trim(),
      parsed.data.author_bio?.trim() || null,
      parsed.data.reviewer_name.trim(),
      parsed.data.reviewer_role?.trim() || "Technical Security Reviewer",
      parsed.data.last_reviewed_at?.trim() || now,
      readTime,
      readTime,
      parsed.data.schema_type,
      parsed.data.featured ? 1 : 0,
      parsed.data.content,
      pub.isPublishedInt,
      pub.publishStatus,
      pub.scheduledFor,
      now,
      parsed.data.id,
    ]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "UPDATE_BLOG",
    target: `/blog/${parsed.data.slug.trim()}`,
    details: {
      operation: "update",
      id: parsed.data.id,
      title: parsed.data.title.trim(),
      publish_status: pub.publishStatus,
      scheduled_for: pub.scheduledFor,
    },
    ipAddress: ip,
  });

  const posts = await query<BlogPostRow>(
    "SELECT * FROM blog_posts ORDER BY published_at DESC"
  );

  return NextResponse.json({
    updated: true,
    posts,
  });
}

const BlogSchedulePatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("publish_now"),
    id: z.string().min(3),
  }),
  z.object({
    action: z.literal("update_schedule"),
    id: z.string().min(3),
    publish_status: z.enum(["published", "scheduled", "draft"]),
    scheduled_for: z.string().max(64).optional().nullable(),
  }),
  z.object({
    action: z.literal("auto_drip"),
    ids: z.array(z.string().min(3)).min(1).max(100),
    start_date_iso: z.string().min(10),
    interval_days: z.number().int().min(1).max(30).default(3),
  }),
]);

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BlogSchedulePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid schedule action payload." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const ip = extractClientIp(request.headers);

  if (parsed.data.action === "publish_now") {
    await execute(
      `UPDATE blog_posts
       SET publish_status = 'published',
           scheduled_for = NULL,
           is_published = 1,
           published_at = $1,
           updated_at = $2
       WHERE id = $3`,
      [now, now, parsed.data.id]
    );

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "PUBLISH_NOW_BLOG",
      target: parsed.data.id,
      details: { id: parsed.data.id, published_at: now },
      ipAddress: ip,
    });
  } else if (parsed.data.action === "update_schedule") {
    const schedIso =
      parsed.data.publish_status === "scheduled" && parsed.data.scheduled_for
        ? new Date(parsed.data.scheduled_for).toISOString()
        : null;
    const isPubInt = parsed.data.publish_status === "draft" ? 0 : 1;

    await execute(
      `UPDATE blog_posts
       SET publish_status = $1,
           scheduled_for = $2,
           is_published = $3,
           updated_at = $4
       WHERE id = $5`,
      [parsed.data.publish_status, schedIso, isPubInt, now, parsed.data.id]
    );

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "SCHEDULE_BLOG",
      target: parsed.data.id,
      details: {
        id: parsed.data.id,
        publish_status: parsed.data.publish_status,
        scheduled_for: schedIso,
      },
      ipAddress: ip,
    });
  } else {
    const startMs = Date.parse(parsed.data.start_date_iso);
    if (!Number.isFinite(startMs)) {
      return NextResponse.json(
        { error: "Invalid start_date_iso timestamp." },
        { status: 400 }
      );
    }

    const stepMs = parsed.data.interval_days * 86_400_000;
    const targetIds = parsed.data.ids;

    await withTransaction(async (client) => {
      for (let idx = 0; idx < targetIds.length; idx++) {
        const slotIso = new Date(startMs + idx * stepMs).toISOString();
        await client.query(
          `UPDATE blog_posts
           SET publish_status = 'scheduled',
               scheduled_for = $1,
               is_published = 1,
               updated_at = $2
           WHERE id = $3`,
          [slotIso, now, targetIds[idx]]
        );
      }
    });

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "AUTO_DRIP_SCHEDULE_BLOG",
      target: "blog_posts",
      details: {
        scheduled_count: parsed.data.ids.length,
        start_date_iso: new Date(startMs).toISOString(),
        interval_days: parsed.data.interval_days,
      },
      ipAddress: ip,
    });
  }

  const posts = await query<BlogPostRow>(
    "SELECT * FROM blog_posts ORDER BY published_at DESC"
  );

  return NextResponse.json({
    updated: true,
    posts,
  });
}

export async function DELETE(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json(
      { error: "Missing id query param." },
      { status: 400 }
    );
  }

  const existing = await queryOne<{ slug: string; title: string }>(
    "SELECT slug, title FROM blog_posts WHERE id = $1",
    [id]
  );

  await execute("DELETE FROM blog_posts WHERE id = $1", [id]);
  const ip = extractClientIp(request.headers);

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "DELETE_BLOG",
    target: existing ? `/blog/${existing.slug}` : id,
    details: {
      id,
      title: existing?.title || null,
    },
    ipAddress: ip,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_BLOG_DELETED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "warning",
    details: `Deleted blog post ${id}.`,
  });

  const posts = await query<BlogPostRow>(
    "SELECT * FROM blog_posts ORDER BY published_at DESC"
  );

  return NextResponse.json({
    deleted: true,
    posts,
  });
}
