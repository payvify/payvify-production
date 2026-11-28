import { config as loadDotenv } from "dotenv";
import path from "node:path";
import pg from "pg";

loadDotenv({ path: path.resolve(process.cwd(), ".env.local") });
loadDotenv({ path: path.resolve(process.cwd(), ".env") });

const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString) {
  console.error("[ERROR] DATABASE_URL is not configured in .env.local or environment.");
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString,
  max: 2,
  allowExitOnIdle: true,
  ssl: { rejectUnauthorized: false },
});

async function main() {
  const targetUsername = process.argv[2];

  let user;
  if (targetUsername) {
    const res = await pool.query(
      "SELECT id, username, role, two_fa_enabled FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1",
      [targetUsername]
    );
    user = res.rows[0];
    if (!user) {
      console.error(`[ERROR] No user found with username "${targetUsername}".`);
      process.exit(1);
    }
  } else {
    const res = await pool.query(
      "SELECT id, username, role, two_fa_enabled FROM users ORDER BY created_at ASC LIMIT 1"
    );
    user = res.rows[0];
    if (!user) {
      console.error(
        "[ERROR] No registered users exist yet. Register an account at /register first."
      );
      process.exit(1);
    }
  }

  const now = new Date().toISOString();
  await pool.query(
    "UPDATE users SET role = 'super_admin', is_verified = 1, updated_at = $1 WHERE id = $2",
    [now, user.id]
  );

  await pool.query(
    `INSERT INTO security_logs (id, user_id, event_type, ip_address, user_agent, severity, details, created_at)
     VALUES ($1, $2, 'ADMIN_PROMOTION_CLI', '127.0.0.1', 'promote-admin.mjs', 'critical', $3, $4)`,
    [
      `sec_${Date.now()}`,
      user.id,
      `Promoted user "${user.username}" to super_admin via CLI (2FA enrollment deferred to /admin?tab=security).`,
      now,
    ]
  );

  console.log("==========================================================");
  console.log("PAYVIFY SUPER ADMIN PROMOTION COMPLETE (POSTGRESQL)");
  console.log(`Username      : ${user.username}`);
  console.log(`New Role      : super_admin`);
  console.log(`2FA Status    : Enroll TOTP or Telegram inside /admin?tab=security after PIN unlock`);
  console.log("Note: Log out and sign back in at /login so your session JWT reflects super_admin.");
  console.log("==========================================================");
}

main()
  .catch((err) => {
    console.error("[promote-admin] Error:", err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
