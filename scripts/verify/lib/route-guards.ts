/**
 * Route-guard audit: reads every API route under src/app/api and checks, per
 * exported HTTP handler, that the access check the route's area requires is
 * made before the handler reads the request body or the database, and that
 * its result is acted on.
 *
 *   admin/**            verifySuperAdminRequest() (or getUnlockedSuperAdmin())
 *   admin/unlock        its own check: signed in as super admin, rate limit,
 *                       master PIN compared in constant time
 *   merchant/**, user/** getAuthenticatedUser() or getMerchantContext()
 *   cron/**             isAuthorizedCronRequest() from the shared cron auth
 *   v1/invoices POST    X-Payvify-Key (pvf_live_), hashed lookup, 401
 *   v1/invoices/[id]    public by design (the checkout calls it): rate limited
 *   everything else     must be on the PUBLIC_ROUTES list below, and rate
 *                       limit every handler that changes something
 *
 * It reads source text, so new routes are checked the moment they exist. It
 * is an audit of what the code says, not a proof: an access check hidden
 * behind a helper in another file is reported as missing (move the check into
 * the handler, or make it a local helper).
 *
 * Pure, apart from listRouteFiles (reads the folder).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { firstIndex, lineOf, listExportLists, listFunctions, maskNonCode, type FunctionSpan } from "./source-scan";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
const MUTATING = new Set<string>(["POST", "PUT", "PATCH", "DELETE"]);

export type RouteClass =
  | "admin"
  | "admin-unlock"
  | "merchant"
  | "user"
  | "cron"
  | "v1-create"
  | "v1-invoice"
  | "public"
  | "unclassified";

/**
 * API routes that are public on purpose, with the reason. A new public route
 * must be added here (after deciding it really needs no sign-in), or the
 * audit fails.
 */
export const PUBLIC_ROUTES: Readonly<Record<string, { reason: string; rateLimitExempt?: string }>> = {
  "ads/impression": { reason: "Counts ad impressions from public pages." },
  "affiliates/track": { reason: "Records referral clicks from public pages." },
  "analytics/collect": { reason: "Cookieless page-view counter of the public site." },
  "auth/login": { reason: "Sign-in; it checks the credentials itself." },
  "auth/logout": {
    reason: "Signs the caller out by clearing the session cookie.",
    rateLimitExempt: "Only clears the caller's own session cookie; it reads and writes nothing.",
  },
  "auth/register": { reason: "Creates a merchant account." },
  "auth/verify-2fa": { reason: "Second sign-in step, bound to the pending-2FA token." },
  contact: { reason: "Public contact form." },
  "docs/woocommerce-plugin": { reason: "Public download of the WooCommerce plugin source." },
  health: { reason: "Public health probe." },
  "public/pay/[username]": { reason: "Payment form on a merchant's public profile." },
  "rates/fiat": { reason: "Fiat exchange rates shown at checkout." },
  "solana-pay/[invoice_id]": { reason: "Solana Pay transaction request, called by the payer's wallet." },
  "solana/blockhash": { reason: "Recent Solana blockhash for the checkout." },
  "telegram/webhook": {
    reason: "Telegram's webhook; authenticated by the secret token header.",
    rateLimitExempt: "The secret token is checked first; messages are then rate limited per chat.",
  },
  "verify-payment": { reason: "Checkout payment check by transaction hash." },
};

export interface RouteFile {
  /** Route path under src/app/api, e.g. "admin/merchants/[userId]". */
  route: string;
  /** Path from the project root with forward slashes. */
  file: string;
  source: string;
}

export interface HandlerFinding {
  route: string;
  file: string;
  method: string;
  line: number;
  routeClass: RouteClass;
  ok: boolean;
  /** The rule this handler is held to. */
  rule: string;
  problems: string[];
}

export function classifyRoute(route: string): RouteClass {
  if (route === "admin/unlock") return "admin-unlock";
  if (route === "admin" || route.startsWith("admin/")) return "admin";
  if (route === "merchant" || route.startsWith("merchant/")) return "merchant";
  if (route === "user" || route.startsWith("user/")) return "user";
  if (route === "cron" || route.startsWith("cron/")) return "cron";
  if (route === "v1/invoices") return "v1-create";
  if (route === "v1/invoices/[invoice_id]") return "v1-invoice";
  if (Object.prototype.hasOwnProperty.call(PUBLIC_ROUTES, route)) return "public";
  return "unclassified";
}

const RULES: Record<RouteClass, string> = {
  admin: "verifySuperAdminRequest() (or getUnlockedSuperAdmin()) before any body or database read, result checked",
  "admin-unlock": "signed-in super admin checked, rate limited, master PIN compared in constant time",
  merchant: "getAuthenticatedUser() or getMerchantContext() before any body or database read, null checked",
  user: "getAuthenticatedUser() before any body or database read, null checked",
  cron: "isAuthorizedCronRequest() from the shared cron auth first, unauthorizedCronResponse() otherwise",
  "v1-create": "X-Payvify-Key with the pvf_live_ prefix, hashed lookup, 401 when missing or unknown, rate limited",
  "v1-invoice": "public by design (checkout); rate limited before any database read",
  public: "listed as public on purpose; every handler that changes something is rate limited",
  unclassified: "every API route must be protected or listed in PUBLIC_ROUTES",
};

/** Calls that read the request body or the database. */
const DATA_ACCESS =
  /\b(?:query|queryOne|execute|rawQuery|rawQueryOne|rawExecute|withTransaction|withRawTransaction|getPool)\s*(?:<[^>()]*>)?\s*\(|\brequest\s*\.\s*(?:json|formData|text|arrayBuffer|blob)\s*\(/;

interface GuardHit {
  /** Position in the handler body where the guard runs (the call, or the helper call that makes it). */
  index: number;
  /** The text where the guard's result is assigned and checked. */
  scope: string;
  viaHelper: string | null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Finds the first place in a handler where one of `guards` runs, directly or
 * through a helper function of the same file (up to three calls deep).
 */
function findGuard(
  body: string,
  guards: RegExp,
  helpers: Map<string, string>,
  depth = 0,
  seen = new Set<string>()
): GuardHit | null {
  const direct = firstIndex(body, guards);
  let best: GuardHit | null = direct >= 0 ? { index: direct, scope: body, viaHelper: null } : null;
  if (depth >= 3) return best;
  for (const [name, helperBody] of helpers) {
    if (seen.has(name)) continue;
    const call = firstIndex(body, new RegExp(`\\b${escapeRegExp(name)}\\s*\\(`));
    if (call < 0) continue;
    if (best && best.index <= call) continue;
    const inner = findGuard(helperBody, guards, helpers, depth + 1, new Set([...seen, name]));
    if (inner) best = { index: call, scope: inner.scope, viaHelper: name };
  }
  return best;
}

/** Whether a helper called before `limit` reads the body or the database itself. */
function helperDataAccessBefore(body: string, limit: number, helpers: Map<string, string>): string | null {
  for (const [name, helperBody] of helpers) {
    const call = firstIndex(body, new RegExp(`\\b${escapeRegExp(name)}\\s*\\(`));
    if (call >= 0 && call < limit && DATA_ACCESS.test(helperBody)) return name;
  }
  return null;
}

/** The variable a guard's result is stored in: `const x = await guard()`, or destructured names. */
function resultBinding(scope: string, guardName: string): { name: string | null; destructured: string[] } {
  const simple = new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=]+)?=\\s*(?:await\\s+)?${guardName}\\s*\\(`).exec(scope);
  if (simple) return { name: simple[1], destructured: [] };
  const destructured = new RegExp(`(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*(?:await\\s+)?${guardName}\\s*\\(`).exec(scope);
  if (destructured) {
    return {
      name: null,
      destructured: destructured[1]
        .split(",")
        .map((p) => p.split(":").pop()!.trim())
        .filter(Boolean),
    };
  }
  return { name: null, destructured: [] };
}

function nullChecked(scope: string, variable: string): boolean {
  const v = escapeRegExp(variable);
  return new RegExp(`!\\s*${v}\\b(?!\\s*[.?\\[])|\\b${v}\\s*={2,3}\\s*null\\b|\\b${v}\\s*==\\s*undefined\\b`).test(scope);
}

interface HandlerSpan {
  method: string;
  body: string;
  rawBody: string;
  line: number;
}

function extractHandlers(source: string, masked: string, spans: FunctionSpan[]): { handlers: HandlerSpan[]; reexported: string[] } {
  const handlers: HandlerSpan[] = [];
  for (const span of spans) {
    if (!span.exported || !(HTTP_METHODS as readonly string[]).includes(span.name)) continue;
    handlers.push({
      method: span.name,
      body: masked.slice(span.bodyStart, span.bodyEnd),
      rawBody: source.slice(span.bodyStart, span.bodyEnd),
      line: lineOf(source, span.start),
    });
  }
  const reexported = listExportLists(masked)
    .filter((e) => (HTTP_METHODS as readonly string[]).includes(e.exported))
    .map((e) => e.exported);
  return { handlers, reexported };
}

/** Audits one route file. */
export function auditRouteSource(route: string, file: string, source: string): HandlerFinding[] {
  const masked = maskNonCode(source);
  const spans = listFunctions(source, masked);
  const routeClass = classifyRoute(route);
  const rule = RULES[routeClass];
  const { handlers, reexported } = extractHandlers(source, masked, spans);
  const findings: HandlerFinding[] = [];

  // Local, non-handler functions a handler may call to do its check.
  const helpers = new Map<string, string>();
  for (const span of spans) {
    if ((HTTP_METHODS as readonly string[]).includes(span.name) && span.exported) continue;
    helpers.set(span.name, masked.slice(span.bodyStart, span.bodyEnd));
  }

  for (const method of reexported) {
    findings.push({
      route,
      file,
      method,
      line: 1,
      routeClass,
      ok: false,
      rule,
      problems: [`${method} is re-exported from another module, so its access check cannot be read here. Define the handler in this file.`],
    });
  }
  if (!handlers.length && !reexported.length) {
    findings.push({
      route,
      file,
      method: "(none)",
      line: 1,
      routeClass,
      ok: false,
      rule,
      problems: ["No exported GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS handler was found in this route file."],
    });
  }

  const usesSharedCronAuth = /from\s*["'](?:\.\.\/_lib\/auth|@\/app\/api\/cron\/_lib\/auth)["']/.test(source);

  for (const h of handlers) {
    const problems: string[] = [];
    const firstData = firstIndex(h.body, DATA_ACCESS);
    const dataLine = firstData >= 0 ? h.line + (h.body.slice(0, firstData).split("\n").length - 1) : 0;
    const requireBefore = (hit: GuardHit | null, what: string) => {
      if (!hit) return;
      if (firstData >= 0 && firstData < hit.index) {
        problems.push(`Reads the request body or the database (line ${dataLine}) before ${what}.`);
      }
      const helper = helperDataAccessBefore(h.body, hit.index, helpers);
      if (helper && helper !== hit.viaHelper) {
        problems.push(`Calls ${helper}(), which reads the body or the database, before ${what}.`);
      }
    };

    if (h.method === "OPTIONS" && firstData < 0) {
      findings.push({ route, file, method: h.method, line: h.line, routeClass, ok: true, rule: "CORS preflight: static answer, no data", problems: [] });
      continue;
    }

    switch (routeClass) {
      case "admin": {
        const hit = findGuard(h.body, /\b(?:verifySuperAdminRequest|getUnlockedSuperAdmin)\s*\(/, helpers);
        if (!hit) {
          problems.push("Never calls verifySuperAdminRequest() or getUnlockedSuperAdmin().");
          break;
        }
        requireBefore(hit, "the super admin check");
        const viaVerify = /\bverifySuperAdminRequest\s*\(/.test(hit.scope);
        if (viaVerify) {
          const binding = resultBinding(hit.scope, "verifySuperAdminRequest");
          const checked = binding.name
            ? new RegExp(`!\\s*${escapeRegExp(binding.name)}\\s*\\.\\s*authorized\\b|\\b${escapeRegExp(binding.name)}\\s*\\.\\s*authorized\\s*[!=]==?\\s*(?:true|false)`).test(hit.scope)
            : binding.destructured.includes("authorized") && /!\s*authorized\b/.test(hit.scope);
          if (!checked) problems.push("Calls verifySuperAdminRequest() but never returns early when .authorized is false.");
        } else {
          const binding = resultBinding(hit.scope, "getUnlockedSuperAdmin");
          if (!binding.name || !nullChecked(hit.scope, binding.name)) {
            problems.push("Calls getUnlockedSuperAdmin() but never returns early when it is null.");
          }
        }
        break;
      }
      case "admin-unlock": {
        const hit = findGuard(h.body, /\bgetAuthenticatedUser\s*\(/, helpers);
        if (!hit) problems.push("Never calls getAuthenticatedUser().");
        else requireBefore(hit, "the sign-in check");
        if (!/role\s*!==\s*["']super_admin["']/.test(h.rawBody)) problems.push('Does not refuse accounts whose role is not "super_admin".');
        if (!/status:\s*403/.test(h.rawBody)) problems.push("Never answers 403 to a non super admin.");
        if (!/\bcheckRateLimit\s*\(/.test(h.body)) problems.push("Is not rate limited.");
        if (/master_pin/.test(h.rawBody) && !(/\bgetAdminMasterPin\s*\(/.test(h.body) && /\btimingSafeEqualStrings\s*\(/.test(h.body))) {
          problems.push("Does not compare the master PIN with timingSafeEqualStrings().");
        }
        break;
      }
      case "merchant":
      case "user": {
        const hit = findGuard(h.body, /\b(?:getAuthenticatedUser|getMerchantContext|verifySuperAdminRequest)\s*\(/, helpers);
        if (!hit) {
          problems.push("Never calls getAuthenticatedUser() or getMerchantContext().");
          break;
        }
        requireBefore(hit, "the sign-in check");
        const guardName = /\bgetMerchantContext\s*\(/.test(hit.scope)
          ? "getMerchantContext"
          : /\bgetAuthenticatedUser\s*\(/.test(hit.scope)
            ? "getAuthenticatedUser"
            : "verifySuperAdminRequest";
        if (guardName === "verifySuperAdminRequest") break;
        const binding = resultBinding(hit.scope, guardName);
        if (!binding.name || !nullChecked(hit.scope, binding.name)) {
          problems.push(`Calls ${guardName}() but never returns early when nobody is signed in (null).`);
        }
        break;
      }
      case "cron": {
        const call = firstIndex(h.body, /!\s*isAuthorizedCronRequest\s*\(/);
        if (call < 0) {
          problems.push("Does not start with `if (!isAuthorizedCronRequest(request))`.");
          break;
        }
        if (!usesSharedCronAuth) problems.push("Does not import isAuthorizedCronRequest from the shared cron auth (cron/_lib/auth.ts).");
        if (!/\bunauthorizedCronResponse\s*\(/.test(h.body)) problems.push("Does not answer unauthorizedCronResponse() when the check fails.");
        requireBefore({ index: call, scope: h.body, viaHelper: null }, "the cron secret check");
        break;
      }
      case "v1-create": {
        if (h.method !== "POST") {
          problems.push(`Only POST is expected on v1/invoices; ${h.method} has no rule.`);
          break;
        }
        const keyRead = firstIndex(h.rawBody, /headers\s*\.\s*get\s*\(\s*["']x-payvify-key["']\s*\)/i);
        if (keyRead < 0) problems.push("Does not read the X-Payvify-Key header.");
        if (!/["']pvf_live_["']/.test(h.rawBody)) problems.push("Does not require the pvf_live_ key prefix.");
        if (!/\bsha256Hex\s*\(/.test(h.body)) problems.push("Does not look the key up by its SHA-256 hash.");
        if (!/status:\s*401/.test(h.rawBody)) problems.push("Never answers 401 for a missing or unknown key.");
        if (!/status\s*!==\s*["']active["']/.test(h.rawBody)) problems.push("Does not refuse a store whose owner is not active.");
        const rate = firstIndex(h.body, /\bcheckRateLimit\s*\(/);
        if (rate < 0) problems.push("Is not rate limited.");
        if (keyRead >= 0 && firstData >= 0 && firstData < keyRead) {
          problems.push(`Reads the body or the database (line ${dataLine}) before the API key.`);
        }
        const json = firstIndex(h.body, /\brequest\s*\.\s*json\s*\(/);
        const lookup = firstIndex(h.body, /\bsha256Hex\s*\(/);
        if (json >= 0 && lookup >= 0 && json < lookup) problems.push("Parses the body before the API key is checked.");
        break;
      }
      case "v1-invoice": {
        const rate = firstIndex(h.body, /\bcheckRateLimit\s*\(/);
        if (rate < 0) problems.push("Is not rate limited.");
        else if (firstData >= 0 && firstData < rate) problems.push(`Reads the body or the database (line ${dataLine}) before the rate limit.`);
        break;
      }
      case "public": {
        const entry = PUBLIC_ROUTES[route];
        if (MUTATING.has(h.method) && !entry.rateLimitExempt && !/\bcheckRateLimit\s*\(/.test(h.body)) {
          problems.push(`${h.method} on a public route is not rate limited (checkRateLimit).`);
        }
        if (route === "telegram/webhook") {
          const auth = firstIndex(h.body, /\bisAuthenticTelegramRequest\s*\(/);
          if (auth < 0) problems.push("Does not check Telegram's secret token (isAuthenticTelegramRequest).");
          else if (firstData >= 0 && firstData < auth) problems.push("Reads the request before checking Telegram's secret token.");
        }
        break;
      }
      case "unclassified":
        problems.push(
          "This route is outside admin/, merchant/, user/, cron/ and v1/invoices and is not in PUBLIC_ROUTES (scripts/verify/lib/route-guards.ts). Protect it, or add it to the list with the reason it is public."
        );
        break;
    }
    findings.push({ route, file, method: h.method, line: h.line, routeClass, ok: problems.length === 0, rule, problems });
  }
  return findings;
}

/** The shared cron auth: CRON_SECRET as a bearer token, compared in constant time, closed in production without it. */
export function auditCronAuthSource(source: string): string[] {
  const masked = maskNonCode(source);
  const problems: string[] = [];
  if (!/\bCRON_SECRET\b/.test(masked)) problems.push("Does not read CRON_SECRET.");
  if (!/\btimingSafeEqualStrings\s*\(/.test(masked)) problems.push("Does not compare the secret with timingSafeEqualStrings().");
  if (!/Bearer /.test(source)) problems.push('Does not expect "Authorization: Bearer <CRON_SECRET>".');
  if (!/NODE_ENV\s*!==\s*["']production["']/.test(source)) {
    problems.push("Does not refuse every request in production when CRON_SECRET is not set.");
  }
  return problems;
}

/** Every route.ts under `apiDir`, as RouteFile entries sorted by route. */
export function listRouteFiles(projectRoot: string, apiDir = join(projectRoot, "src", "app", "api")): RouteFile[] {
  const out: RouteFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (name === "route.ts" || name === "route.tsx" || name === "route.js") {
        const routeDir = relative(apiDir, dir).split(sep).join("/");
        out.push({
          route: routeDir,
          file: relative(projectRoot, full).split(sep).join("/"),
          source: readFileSync(full, "utf8"),
        });
      }
    }
  };
  walk(apiDir);
  return out.sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : 0));
}

/** Audits every route file. */
export function auditAllRoutes(files: readonly RouteFile[]): HandlerFinding[] {
  return files.flatMap((f) => auditRouteSource(f.route, f.file, f.source));
}

/** Public routes listed in PUBLIC_ROUTES that no longer exist (the list should be kept tidy). */
export function stalePublicRoutes(files: readonly RouteFile[]): string[] {
  const present = new Set(files.map((f) => f.route));
  return Object.keys(PUBLIC_ROUTES).filter((route) => !present.has(route));
}

export function describeFinding(f: HandlerFinding): string {
  return `${f.ok ? "ok  " : "FAIL"} ${f.method.padEnd(7)} /api/${f.route} (${f.file}:${f.line})${f.ok ? "" : `\n       ${f.problems.join("\n       ")}`}`;
}
