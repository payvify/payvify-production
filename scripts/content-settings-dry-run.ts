/**
 * Usage: npx tsx scripts/content-settings-dry-run.ts [--samples <n>] [--json <out.json>]
 *
 *   --samples <n>   samples printed per category (default 12)
 *   --json <file>   also writes every planned change (old and new around the
 *                   first difference) and every review item as JSON
 *
 * Shows what the settings token step of the bootstrap would change in the
 * database DATABASE_URL points at (applyContentSettingsTokens in
 * src/lib/db.ts, planned by src/lib/content-settings-tokens.ts), and changes
 * nothing:
 *   - one transaction, BEGIN READ ONLY with statement_timeout 20 s and
 *     lock_timeout 2 s, rolled back at the end; only SELECTs run in it;
 *   - it never runs the bootstrap, the seed or any other step of db.ts;
 *   - it prints, per category, (a) the module's value, (b) the stored value
 *     with its figures as tokens, and unchanged: the number of columns and
 *     rows, then samples (old -> new around the first difference), the
 *     figures the tokenizer left for a person, and columns left as they are.
 *
 * DATABASE_URL comes from the environment only: this script never loads an
 * .env file, and it prints no connection detail. Exit code 0 when it ran
 * (whatever it found), 1 on an error or a missing DATABASE_URL.
 */

import { writeFileSync } from "node:fs";
import { CONTENT_CORRECTIONS_MARKER_KEY } from "../src/lib/content-corrections";
import {
  SETTINGS_TOKEN_TABLES,
  planSettingsTokenRow,
  selectSettingsTokenRows,
  summarizeSettingsTokenPlans,
  type SettingsTokenRowPlan,
} from "../src/lib/content-settings-tokens";

/** The part of a pg client the dry run uses. */
export interface ReadOnlyQueryClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

/**
 * Reads every row the step would look at inside one read-only transaction
 * and returns the plans, and whether the step's marker is recorded already
 * (then the bootstrap does not run the step again). The transaction is
 * rolled back, also on an error.
 */
export async function planFromDatabase(
  client: ReadOnlyQueryClient
): Promise<{ plans: SettingsTokenRowPlan[]; markerRecorded: boolean }> {
  const plans: SettingsTokenRowPlan[] = [];
  let markerRecorded = false;
  await client.query("BEGIN READ ONLY");
  try {
    await client.query("SET LOCAL statement_timeout = '20s'");
    await client.query("SET LOCAL lock_timeout = '2s'");
    const marker = await client.query("SELECT COUNT(*)::int AS n FROM system_settings WHERE key = $1", [
      CONTENT_CORRECTIONS_MARKER_KEY,
    ]);
    markerRecorded = Number(marker.rows[0]?.n ?? 0) > 0;
    for (const table of SETTINGS_TOKEN_TABLES) {
      const select = selectSettingsTokenRows(table);
      const res = await client.query(select.sql, select.params);
      for (const row of res.rows) plans.push(planSettingsTokenRow(table, row));
    }
  } finally {
    await client.query("ROLLBACK");
  }
  return { plans, markerRecorded };
}

function parseArgs(argv: string[]): { samples: number; json: string | null } {
  let samples = 12;
  let json: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--samples") samples = Math.max(0, Number(argv[++i] ?? "12") || 0);
    else if (a === "--json") json = argv[++i] ?? null;
    else if (a === "--help" || a === "-h") {
      console.log("Usage: npx tsx scripts/content-settings-dry-run.ts [--samples <n>] [--json <out.json>]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }
  return { samples, json };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL?.trim()) {
    console.error("DATABASE_URL is not set. This script reads it from the environment and never loads an .env file.");
    process.exit(1);
  }
  // The project's pool (same TLS settings as the site). Only a client is taken
  // from it; db.ts's bootstrap never runs.
  const { getPool } = await import("../src/lib/db");
  const pool = getPool();
  const client = await pool.connect();
  let result: Awaited<ReturnType<typeof planFromDatabase>>;
  try {
    result = await planFromDatabase(client);
  } finally {
    client.release();
    await pool.end();
  }
  const summary = summarizeSettingsTokenPlans(result.plans, { samples: args.samples });
  console.log(
    result.markerRecorded
      ? `Marker ${CONTENT_CORRECTIONS_MARKER_KEY} is recorded: the bootstrap will not run this step again.\n`
      : `Marker ${CONTENT_CORRECTIONS_MARKER_KEY} is not recorded: the next full bootstrap runs this step.\n`
  );
  console.log(summary.text);
  if (args.json) {
    writeFileSync(args.json, JSON.stringify({ markerRecorded: result.markerRecorded, ...summary.json }, null, 2));
    console.log(`\nJSON written to ${args.json}`);
  }
}

const invokedDirectly = /content-settings-dry-run\.ts$/.test((process.argv[1] ?? "").replace(/\\/g, "/"));
if (invokedDirectly) {
  main().catch((err) => {
    console.error("Dry run failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
