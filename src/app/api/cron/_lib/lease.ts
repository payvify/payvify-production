import { randomBytes } from "node:crypto";
import { execute, queryOne } from "@/lib/db";

/**
 * A short lease in system_settings so that two payment sweeps never run at
 * the same time. Scheduled runs can overlap: Vercel places each 15-minute run
 * anywhere in its window, so two runs can start seconds apart, after an outage
 * missed runs are delivered back to back, and the daily maintenance starts at
 * 03:00 together with a sweep. Two sweeps at once would check the same
 * invoices and retry the same webhooks twice.
 *
 * The value is `<expiry ISO>|<random token>`: ISO times compare as text, so
 * an expired lease is any value below the current time. A run that dies keeps
 * its lease only until the expiry, which is longer than a run can last.
 */

export const SWEEP_LEASE_KEY = "cron_sweep_lease_until";

/** Longer than a run's maxDuration (60 seconds), so a live run never loses it. */
export const SWEEP_LEASE_TTL_MS = 120_000;

export interface CronLease {
  key: string;
  token: string;
}

/** Takes the lease when it is free or expired; null when another run holds it. */
export async function acquireCronLease(
  key: string,
  ttlMs: number
): Promise<CronLease | null> {
  const now = new Date();
  const token = `${new Date(now.getTime() + ttlMs).toISOString()}|${randomBytes(6).toString("hex")}`;
  const row = await queryOne<{ key: string }>(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
       WHERE system_settings.value < $3
          OR system_settings.value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
     RETURNING key`,
    [key, token, now.toISOString()]
  );
  return row ? { key, token } : null;
}

/** Gives the lease back early, if this run still holds it. */
export async function releaseCronLease(lease: CronLease): Promise<void> {
  const nowIso = new Date().toISOString();
  await execute(
    "UPDATE system_settings SET value = $3, updated_at = $3 WHERE key = $1 AND value = $2",
    [lease.key, lease.token, nowIso]
  );
}
