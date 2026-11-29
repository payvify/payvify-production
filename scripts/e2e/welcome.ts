// The welcome email end to end, through the real registration route, inside one
// database transaction that is rolled back. Calls to Resend and Telegram are
// answered locally and recorded (see _no-telegram.ts): no email or alert leaves
// this machine, and no account, log row or setting is left behind.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { Client } from "pg";
import { Wallet } from "ethers";

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

type Intercepted = { headers: Record<string, string>; hasAuthorization: boolean; body: any };
const outbox = (): Intercepted[] => (globalThis as any).__payvifyInterceptedEmails || [];
const deferred = new Set<Promise<void>>();
(globalThis as any).__payvifyDeferredTasks = deferred;
/** Waits for the work registration starts after its response (alert, welcome email). */
async function drain() {
  for (let i = 0; i < 100 && deferred.size > 0; i++) await Promise.allSettled([...deferred]);
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '60s'");
  // The registration route opens its own transaction: inside this one it becomes a savepoint.
  let depth = 0;
  const txClient = {
    query: (sql: any, params?: any) => {
      const text = typeof sql === "string" ? sql.trim().toUpperCase() : "";
      if (text === "BEGIN") return client.query(`SAVEPOINT nested_${++depth}`);
      if (text === "COMMIT") return client.query(`RELEASE SAVEPOINT nested_${depth--}`);
      if (text === "ROLLBACK") return client.query(`ROLLBACK TO SAVEPOINT nested_${depth--}`);
      return params === undefined ? client.query(sql) : client.query(sql, params);
    },
    release: () => undefined,
  };
  (globalThis as any).__payvifyPgPool = { query: txClient.query, connect: async () => txClient, on: () => undefined, end: async () => undefined };

  try {
    const db = await import("../../src/lib/db");
    const runtimeConfig = await import("../../src/lib/runtime-config");
    const route = await import("../../src/app/api/auth/register/route");
    const runtime = await runtimeConfig.getRuntimeConfig({ bypassCache: true });
    check(Boolean(runtime.resendApiKey), "a Resend key is configured (read from the encrypted vault)");
    check(runtime.welcomeEmailEnabled, "the welcome email is on by default");

    const tag = Date.now().toString(36);
    let n = 0;
    const register = async (email?: string) => {
      n++;
      const username = `e2e_welcome_${tag}_${n}`;
      const password = `E2e-pass-${tag}-${n}-long`;
      const res = await route.POST(
        new Request("https://payvify.io/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json", "user-agent": "payvify-e2e/welcome" },
          body: JSON.stringify({
            username,
            password,
            email: email ?? "",
            payout_wallet: Wallet.createRandom().address,
            store_name: `E2E Store ${n}`,
          }),
        })
      );
      const data = await res.json();
      await drain();
      return { status: res.status, data, username, password };
    };
    const logsFor = (userId: string) =>
      db.query<{ event_type: string; severity: string; details: string }>(
        "SELECT event_type, severity, details FROM security_logs WHERE user_id = $1 ORDER BY created_at",
        [userId]
      );

    console.log("[registration with an email address]");
    const addrA = `e2e-${tag}-a@example.com`;
    let mark = outbox().length;
    const a = await register(addrA);
    check(a.status === 201, "registration succeeds");
    const sentA = outbox().slice(mark);
    check(sentA.length === 1, "exactly one email is handed to Resend");
    const mailA = sentA[0]?.body || {};
    check(JSON.stringify(mailA.to) === JSON.stringify([addrA]), "it goes to the address given at registration");
    check(mailA.from === runtime.contactFromEmail, "from the configured sender");
    check(mailA.reply_to === runtime.contactToEmail, "replies go to the support inbox");
    check(mailA.subject === "Welcome to Payvify: your merchant account is ready", "with the fixed subject");
    check(sentA[0]?.headers["idempotency-key"] === `welcome-${a.data.user_id}`, "with an idempotency key tied to the account");
    check(JSON.stringify(mailA.tags) === JSON.stringify([{ name: "category", value: "welcome" }]), "tagged as a welcome email");
    check(sentA[0]?.hasAuthorization === true, "authenticated with the stored key");
    const bodies = `${mailA.text}\n${mailA.html}`;
    check(
      bodies.includes(a.username) && bodies.includes(a.data.user_id) && bodies.includes(a.data.default_store_id),
      "it names the username, merchant ID and store ID"
    );
    check(!bodies.includes(a.password), "it does not contain the password");
    check(Boolean(a.data.personal_api_key) && !bodies.includes(a.data.personal_api_key), "it does not contain the Personal Access API Key");
    check(!bodies.includes("E2E Store 1"), "nor the store name the registrant typed");
    check(
      ["dashboard", "guides", "docs"].every((p) => bodies.includes(`https://payvify.io/${p}`)),
      "it links the dashboard, the guides and the docs"
    );
    const logA = await logsFor(a.data.user_id);
    const sentLog = logA.find((r) => r.event_type === "WELCOME_EMAIL_SENT");
    check(Boolean(sentLog) && /Resend \(id e2e-email-\d+\)/.test(sentLog!.details), "the security log records the Resend id");
    check(!logA.some((r) => r.details.includes(addrA)), "the security log does not contain the address");

    console.log("[the same address again, in capitals]");
    mark = outbox().length;
    const b = await register(addrA.toUpperCase());
    check(b.status === 201, "registration still succeeds");
    check(outbox().length === mark, "no second email to that address within 24 hours");
    check((await logsFor(b.data.user_id)).some((r) => r.event_type === "WELCOME_EMAIL_RATE_LIMITED"), "the skipped email is logged");

    console.log("[registration without an email address]");
    mark = outbox().length;
    const c = await register();
    check(c.status === 201 && outbox().length === mark, "no address, no email");
    check(!(await logsFor(c.data.user_id)).some((r) => r.event_type.startsWith("WELCOME_EMAIL")), "and nothing about it in the log");

    console.log("[Resend refuses the email]");
    (globalThis as any).__payvifyResendResponder = () =>
      new Response(
        JSON.stringify({
          statusCode: 403,
          name: "validation_error",
          message: "The payvify.io domain is not verified. Please, add and verify your domain on https://resend.com/domains",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    const addrD = `e2e-${tag}-d@example.com`;
    const d = await register(addrD);
    delete (globalThis as any).__payvifyResendResponder;
    check(d.status === 201, "registration succeeds even when the email is refused");
    const failLog = (await logsFor(d.data.user_id)).find((r) => r.event_type === "WELCOME_EMAIL_FAILED");
    check(Boolean(failLog) && /HTTP 403/.test(failLog!.details) && /not verified/.test(failLog!.details), "the refusal and its reason are logged");
    check(!String(failLog?.details).includes(addrD), "without the address");

    console.log("[the hourly ceiling]");
    await client.query(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES ('welcome_email:all', $1, $2)
       ON CONFLICT (key) DO UPDATE SET count = EXCLUDED.count, reset_at = EXCLUDED.reset_at`,
      [30, Date.now() + 3_600_000]
    );
    mark = outbox().length;
    const g = await register(`e2e-${tag}-g@example.com`);
    check(g.status === 201 && outbox().length === mark, "after 30 welcome emails in an hour, the next one waits");
    check((await logsFor(g.data.user_id)).some((r) => r.event_type === "WELCOME_EMAIL_RATE_LIMITED" && /per hour/.test(r.details)), "and says why in the log");
    await client.query("DELETE FROM rate_limits WHERE key = 'welcome_email:all'");

    console.log("[switched off in the admin]");
    await db.setSystemSetting("welcome_email_enabled", "false");
    runtimeConfig.invalidateRuntimeConfigCache();
    mark = outbox().length;
    const e = await register(`e2e-${tag}-e@example.com`);
    check(e.status === 201 && outbox().length === mark, "no email while the switch is off");
    await client.query("DELETE FROM system_settings WHERE key = 'welcome_email_enabled'");
    runtimeConfig.invalidateRuntimeConfigCache();

    console.log("[no Resend key at all]");
    await client.query("UPDATE system_settings SET value = '' WHERE key = 'vault_resend_api_key_enc'");
    runtimeConfig.invalidateRuntimeConfigCache();
    mark = outbox().length;
    const f = await register(`e2e-${tag}-f@example.com`);
    check(f.status === 201 && outbox().length === mark, "registration succeeds and nothing is sent");
  } finally {
    await drain();
    await client.query("ROLLBACK");
    const left = await client.query(
      `SELECT (SELECT COUNT(*)::int FROM users WHERE username LIKE 'e2e\\_welcome\\_%') AS users,
              (SELECT COUNT(*)::int FROM security_logs WHERE event_type LIKE 'WELCOME\\_EMAIL\\_%') AS logs,
              (SELECT COUNT(*)::int FROM system_settings WHERE key = 'welcome_email_enabled') AS switch_rows,
              (SELECT LENGTH(value) > 0 FROM system_settings WHERE key = 'vault_resend_api_key_enc') AS key_intact`
    );
    const r = left.rows[0];
    console.log(`rolled back — test accounts left: ${r.users} | welcome log rows: ${r.logs} | switch rows: ${r.switch_rows} | Resend key intact: ${r.key_intact}`);
    await client.end();
  }
  console.log(`emails intercepted: ${outbox().length} (none sent)`);
  console.log(failed === 0 ? "WELCOME EMAIL PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 700) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
