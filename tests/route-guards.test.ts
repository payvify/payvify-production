import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PUBLIC_ROUTES,
  auditAllRoutes,
  auditCronAuthSource,
  auditRouteSource,
  classifyRoute,
  describeFinding,
  listRouteFiles,
  stalePublicRoutes,
} from "../scripts/verify/lib/route-guards";
import { listFunctions, maskNonCode } from "../scripts/verify/lib/source-scan";

// A static scan of every API route file: it reads the source, so a route
// added by anyone this round is held to the same rules the moment it exists.

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const files = listRouteFiles(ROOT);
const findings = auditAllRoutes(files);

test("every API handler in the tree passes the access-check audit", () => {
  const bad = findings.filter((f) => !f.ok);
  assert.ok(files.length > 40, `only ${files.length} route files found`);
  assert.deepEqual(bad.map(describeFinding), [], `\n${bad.map(describeFinding).join("\n")}`);
});

test("each protected area has handlers, and every handler of it is held to that area's rule", () => {
  const byClass = (c: string) => findings.filter((f) => f.routeClass === c);
  for (const c of ["admin", "admin-unlock", "merchant", "user", "cron", "v1-create", "v1-invoice", "public"]) {
    assert.ok(byClass(c).length > 0, `no handler classified as ${c}`);
  }
  assert.equal(byClass("unclassified").length, 0, byClass("unclassified").map((f) => f.route).join(", "));
  for (const f of byClass("admin")) assert.match(f.rule, /verifySuperAdminRequest/);
  assert.ok(byClass("cron").every((f) => f.method === "GET"), "cron routes are called with GET by the scheduler");
  // Every exported handler is found: the count matches a plain search of the sources.
  const exported = files.reduce((n, f) => n + (f.source.match(/^export (async )?function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm) || []).length, 0);
  assert.equal(findings.filter((f) => f.method !== "(none)").length, exported);
});

test("the route classes follow the folder layout", () => {
  assert.equal(classifyRoute("admin/fees"), "admin");
  assert.equal(classifyRoute("admin/merchants/[userId]"), "admin");
  assert.equal(classifyRoute("admin/unlock"), "admin-unlock");
  assert.equal(classifyRoute("merchant/invoices/export"), "merchant");
  assert.equal(classifyRoute("user/tour"), "user");
  assert.equal(classifyRoute("cron/sweep"), "cron");
  assert.equal(classifyRoute("v1/invoices"), "v1-create");
  assert.equal(classifyRoute("v1/invoices/[invoice_id]"), "v1-invoice");
  assert.equal(classifyRoute("health"), "public");
  assert.equal(classifyRoute("something/new"), "unclassified");
});

test("the public list names only routes that exist, each with a reason", () => {
  assert.deepEqual(stalePublicRoutes(files), []);
  for (const [route, entry] of Object.entries(PUBLIC_ROUTES)) assert.ok(entry.reason.length > 10, `${route} has no reason`);
});

test("the shared cron check is a constant-time bearer comparison, closed in production without a secret", () => {
  assert.deepEqual(auditCronAuthSource(readFileSync(join(ROOT, "src/app/api/cron/_lib/auth.ts"), "utf8")), []);
  const weak = `export function isAuthorizedCronRequest(request: Request) {
    return request.headers.get("authorization") === "Bearer " + process.env.CRON_SECRET;
  }`;
  const problems = auditCronAuthSource(weak);
  assert.ok(problems.some((p) => /timingSafeEqualStrings/.test(p)));
  assert.ok(problems.some((p) => /production/.test(p)));
});

// ---------------------------------------------------------------- synthetic

const one = (route: string, source: string) => {
  const out = auditRouteSource(route, `src/app/api/${route}/route.ts`, source);
  assert.equal(out.length, 1, `expected one handler, got ${out.map((f) => f.method).join(",")}`);
  return out[0];
};

test("an admin handler without the super admin check is caught", () => {
  const f = one("admin/example", `
    import { NextResponse } from "next/server";
    import { query } from "@/lib/db";
    // verifySuperAdminRequest() is mentioned in this comment only.
    export async function GET() {
      const rows = await query("SELECT * FROM users");
      return NextResponse.json({ rows, note: "verifySuperAdminRequest()" });
    }`);
  assert.equal(f.ok, false);
  assert.match(f.problems.join(" "), /Never calls verifySuperAdminRequest/);
});

test("an admin handler that reads the body or the database before the check is caught", () => {
  const f = one("admin/example", `
    export async function POST(request: Request) {
      const body = await request.json();
      const guard = await verifySuperAdminRequest();
      if (!guard.authorized) return guard.response;
      return NextResponse.json(body);
    }`);
  assert.equal(f.ok, false);
  assert.match(f.problems.join(" "), /before the super admin check/);
});

test("an admin handler that ignores the check's result is caught", () => {
  const f = one("admin/example", `
    export async function GET() {
      const guard = await verifySuperAdminRequest();
      return NextResponse.json({ ok: true, who: guard });
    }`);
  assert.equal(f.ok, false);
  assert.match(f.problems.join(" "), /never returns early/);
});

test("a check made by a local helper, a destructured result and getUnlockedSuperAdmin are accepted", () => {
  assert.equal(
    one("admin/example", `
      async function requireAdmin() {
        const guard = await verifySuperAdminRequest();
        if (!guard.authorized) return guard.response;
        return null;
      }
      export async function DELETE(request: Request) {
        const denied = await requireAdmin();
        if (denied) return denied;
        await execute("DELETE FROM x WHERE id = $1", [new URL(request.url).searchParams.get("id")]);
        return NextResponse.json({ ok: true });
      }`).ok,
    true
  );
  assert.equal(
    one("admin/example", `
      export async function GET() {
        const { authorized, response } = await verifySuperAdminRequest();
        if (!authorized) return response;
        return NextResponse.json(await query("SELECT 1"));
      }`).ok,
    true
  );
  assert.equal(
    one("admin/example", `
      export async function GET() {
        const admin = await getUnlockedSuperAdmin();
        if (!admin) return NextResponse.json({ error: "no" }, { status: 403 });
        return NextResponse.json(await queryOne("SELECT 1"));
      }`).ok,
    true
  );
});

test("a merchant handler must refuse when nobody is signed in", () => {
  const missing = one("merchant/example", `
    export async function GET() {
      const auth = await getAuthenticatedUser();
      return NextResponse.json(await query("SELECT * FROM merchants WHERE user_id = $1", [auth?.user.id]));
    }`);
  assert.equal(missing.ok, false);
  assert.match(missing.problems.join(" "), /never returns early when nobody is signed in/);
  const ok = one("merchant/example", `
    export async function GET(request: Request) {
      const ctx = await getMerchantContext();
      if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      return NextResponse.json(await query("SELECT 1"));
    }`);
  assert.equal(ok.ok, true, ok.problems.join(" "));
  const none = one("user/example", `export async function PATCH(request: Request) { const b = await request.json(); return NextResponse.json(b); }`);
  assert.equal(none.ok, false);
});

test("a cron handler must start with the shared cron check", () => {
  const bad = one("cron/example", `
    export async function GET(request: Request) {
      if (request.headers.get("x-vercel-cron")) await execute("DELETE FROM rate_limits");
      return NextResponse.json({ ok: true });
    }`);
  assert.equal(bad.ok, false);
  const good = one("cron/example", `
    import { isAuthorizedCronRequest, unauthorizedCronResponse } from "../_lib/auth";
    export async function GET(request: Request) {
      if (!isAuthorizedCronRequest(request)) {
        return unauthorizedCronResponse();
      }
      await execute("DELETE FROM rate_limits WHERE reset_at < $1", [Date.now()]);
      return NextResponse.json({ ok: true });
    }`);
  assert.equal(good.ok, true, good.problems.join(" "));
});

test("the invoice API must check the pvf_live_ key by its hash before reading the body", () => {
  const bad = one("v1/invoices", `
    export async function POST(request: Request) {
      const body = await request.json();
      const merchant = await queryOne("SELECT * FROM merchants WHERE api_key_hash = $1", [request.headers.get("x-payvify-key")]);
      return NextResponse.json({ merchant, body });
    }`);
  assert.equal(bad.ok, false);
  const problems = bad.problems.join(" ");
  assert.match(problems, /pvf_live_/);
  assert.match(problems, /SHA-256/);
  assert.match(problems, /401/);
  assert.match(problems, /rate limited/);
});

test("public routes must be listed, and rate limit what they change", () => {
  const unlisted = one("brand-new", `export async function POST(request: Request) { return NextResponse.json(await request.json()); }`);
  assert.equal(unlisted.ok, false);
  assert.match(unlisted.problems.join(" "), /PUBLIC_ROUTES/);
  const unlimited = one("contact", `export async function POST(request: Request) { await execute("INSERT INTO contact_messages VALUES ($1)", [await request.text()]); return NextResponse.json({ ok: true }); }`);
  assert.equal(unlimited.ok, false);
  assert.match(unlimited.problems.join(" "), /not rate limited/);
  const exempt = one("auth/logout", `export async function POST() { const res = NextResponse.json({ ok: true }); res.cookies.delete("payvify_session"); return res; }`);
  assert.equal(exempt.ok, true);
});

test("a handler re-exported from another module is reported, not trusted", () => {
  const out = auditRouteSource("admin/example", "src/app/api/admin/example/route.ts", `export { GET, handler as POST } from "./impl";`);
  assert.equal(out.length, 2);
  assert.ok(out.every((f) => !f.ok && /re-exported/.test(f.problems[0])));
});

test("the scanner is not fooled by regular expressions, template literals or typed parameters", () => {
  const source = `
    const ID = /^inv_[0-9a-f]{20}$/;
    const tricky = \`}{ \${"}"} \${ { a: 1 }.a } \\\` {\`;
    type Ctx = { params: Promise<{ invoice_id: string }> };
    export async function GET(request: Request, { params }: { params: Promise<{ invoice_id: string }> }): Promise<Response> {
      const rl = await checkRateLimit("poll:" + "}", 10, 60_000);
      if (!rl.allowed) return NextResponse.json({ error: "slow down" }, { status: 429 });
      const { invoice_id } = await params;
      if (!ID.test(invoice_id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
      return NextResponse.json(await queryOne("SELECT * FROM invoices WHERE id = $1", [invoice_id]));
    }
    export async function POST(request: Request, ctx: Ctx) {
      const limiter = await checkRateLimit(\`act:\${"x"}\`, 60, 60_000);
      if (!limiter.allowed) return NextResponse.json({}, { status: 429 });
      return NextResponse.json(await request.json());
    }`;
  const out = auditRouteSource("v1/invoices/[invoice_id]", "x/route.ts", source);
  assert.deepEqual(out.map((f) => `${f.method}:${f.ok}`), ["GET:true", "POST:true"], JSON.stringify(out.map((f) => f.problems)));
  const masked = maskNonCode(source);
  assert.equal(masked.length, source.length);
  const spans = listFunctions(source, masked).filter((s) => s.exported);
  assert.deepEqual(spans.map((s) => s.name), ["GET", "POST"]);
  // The GET body ends at its own closing brace, not inside the template literal or the regex.
  const getBody = source.slice(spans[0].bodyStart, spans[0].bodyEnd);
  assert.ok(getBody.trim().endsWith("}") && getBody.includes("WHERE id = $1") && !getBody.includes("export async function POST"));
});
