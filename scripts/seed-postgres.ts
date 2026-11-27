import { config as loadDotenv } from "dotenv";
import path from "node:path";

loadDotenv({ path: path.resolve(process.cwd(), ".env.local") });
loadDotenv({ path: path.resolve(process.cwd(), ".env") });

import {
  ensureDatabaseReady,
  getPool,
  rawQueryOne,
} from "../src/lib/db";
import { buildLiveContentWhereClause } from "../src/lib/content-visibility";

async function main() {
  const start = Date.now();
  await ensureDatabaseReady({ forceFullSeed: true });

  const { clause: blogLiveClause, nowIso } = buildLiveContentWhereClause(
    undefined,
    1
  );

  const summary = await rawQueryOne<{
    guides_total: number;
    blog_total: number;
    blog_live: number;
    blog_scheduled: number;
    system_settings_count: number;
    rpc_endpoints_count: number;
    ad_slots_count: number;
    aml_addresses_count: number;
  }>(
    `SELECT
      (SELECT COUNT(*)::int FROM guides) AS guides_total,
      (SELECT COUNT(*)::int FROM blog_posts) AS blog_total,
      (SELECT COUNT(*)::int FROM blog_posts WHERE is_published = 1 AND ${blogLiveClause}) AS blog_live,
      (SELECT COUNT(*)::int FROM blog_posts WHERE publish_status = 'scheduled' AND (scheduled_for IS NULL OR scheduled_for > $1)) AS blog_scheduled,
      (SELECT COUNT(*)::int FROM system_settings) AS system_settings_count,
      (SELECT COUNT(*)::int FROM rpc_endpoints) AS rpc_endpoints_count,
      (SELECT COUNT(*)::int FROM ad_slots) AS ad_slots_count,
      (SELECT COUNT(*)::int FROM aml_screened_addresses) AS aml_addresses_count`,
    [nowIso]
  );

  console.log("==========================================================");
  console.log("PAYVIFY POSTGRESQL SCHEMA & CONTENT SEED COMPLETE");
  console.log(`Elapsed ms          : ${Date.now() - start}`);
  console.log(`Guides Total        : ${summary?.guides_total ?? 0}`);
  console.log(`Blog Articles Total : ${summary?.blog_total ?? 0}`);
  console.log(`Blog Articles Live  : ${summary?.blog_live ?? 0}`);
  console.log(`Blog Scheduled Drip : ${summary?.blog_scheduled ?? 0}`);
  console.log(`System Settings     : ${summary?.system_settings_count ?? 0}`);
  console.log(`RPC Endpoints       : ${summary?.rpc_endpoints_count ?? 0}`);
  console.log(`Ad Slots            : ${summary?.ad_slots_count ?? 0}`);
  console.log(`AML Reference Addrs : ${summary?.aml_addresses_count ?? 0}`);
  console.log("==========================================================");

  await getPool().end();
}

main().catch(async (err) => {
  console.error("[db:seed] Failed:", err instanceof Error ? err.message : err);
  try {
    await getPool().end();
  } catch {
    // ignore cleanup error
  }
  process.exit(1);
});
