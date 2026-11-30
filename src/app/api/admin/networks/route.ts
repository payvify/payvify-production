import { NextResponse } from "next/server";
import {
  checkRateLimit,
  getSystemSettingsMap,
  logAdminAudit,
  logSecurityEvent,
  setSystemSetting,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { getRuntimeConfig, invalidateRuntimeConfigCache } from "@/lib/runtime-config";
import { extractClientIp } from "@/lib/security";
import { loadAdminNetworksView } from "@/lib/admin-multichain-settings";
import {
  applyNetworksPatch,
  changesNeedStepUp,
  describeNetworkControlChange,
  parseNetworksPatch,
  planNetworkControlWrites,
  readNetworkControls,
} from "@/lib/admin-networks-view";

export const dynamic = "force-dynamic";
// Live reads ask four router contracts and the price feeds, each with its own time limit.
export const maxDuration = 30;

/**
 * GET: the Networks & Coins view, read fresh from the settings.
 * `?live=1` adds what only the chains and price feeds know (router fee and
 * treasury, EURC on the Base router, coin prices); `&refresh=1` skips their
 * one-minute caches.
 */
export async function GET(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const url = new URL(request.url);
  const live = url.searchParams.get("live") === "1";
  const refresh = url.searchParams.get("refresh") === "1";

  if (live) {
    // Each live read calls public RPC endpoints and price feeds.
    const limit = await checkRateLimit(`admin_networks_live:${guard.auth.user.id}`, 20, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many live refreshes. Wait a minute and try again." },
        { status: 429 }
      );
    }
  }

  try {
    const view = await loadAdminNetworksView({ live, bypassLiveCache: refresh });
    return NextResponse.json({ view });
  } catch (err) {
    console.error("[admin/networks] GET failed", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Could not load the networks view. Try again in a moment." },
      { status: 500 }
    );
  }
}

/**
 * PATCH { network, chain_enabled?, confirmations?, coins?: { <COIN>: { enabled?, min_usd?, max_usd? } } }
 *
 * Network and coin switches and per-coin limits need no step-up (like the
 * other kill switches); confirmations do, because they decide when a payment
 * counts. A coin limit outside the global invoice range is refused (400).
 * Every change is audited with its old and new value. The current values are
 * read from system_settings here, never taken from the client.
 */
export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  const limit = await checkRateLimit(`admin_networks_patch:${guard.auth.user.id}`, 40, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many changes in a short time. Wait a minute and try again." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = parseNetworksPatch(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const patch = parsed.patch;

  const [settings, runtime] = await Promise.all([
    getSystemSettingsMap(),
    getRuntimeConfig({ bypassCache: true }),
  ]);
  const before = readNetworkControls(settings, runtime.confirmationsRequired);
  // Coin limits this patch sets are checked against the global range in
  // force: a coin minimum above the global maximum (nothing could be paid in
  // the coin) or a coin maximum below the global minimum is refused.
  const applied = applyNetworksPatch(before, patch, {
    minUsd: runtime.minInvoiceUsd,
    maxUsd: runtime.maxInvoiceUsd,
  });
  if (!applied.ok) {
    return NextResponse.json({ error: applied.error }, { status: 400 });
  }
  const { next, changes } = applied;

  if (changes.length === 0) {
    const view = await loadAdminNetworksView({ prefetched: { sysMap: settings, runtime } });
    return NextResponse.json({ updated: false, changes: [], summary: [], view });
  }

  const needsStepUp = changesNeedStepUp(changes);
  if (needsStepUp) {
    const denied = await requireAdminStepUp({
      request,
      body,
      user: guard.auth.user,
      action: "NETWORK_CONFIRMATIONS",
      target: `network:${patch.network}`,
      ip,
    });
    if (denied) {
      await logSecurityEvent({
        userId: guard.auth.user.id,
        eventType: "ADMIN_NETWORK_CONTROLS_STEP_UP_FAILED",
        ipAddress: ip,
        userAgent,
        severity: "critical",
        details: `Rejected a confirmations change on ${patch.network} without valid step-up verification.`,
      });
      return denied;
    }
  }

  const writes = planNetworkControlWrites(before, next, changes);
  for (const write of writes) {
    await setSystemSetting(write.key, write.value);
  }
  invalidateRuntimeConfigCache();

  const summary = changes.map(describeNetworkControlChange);
  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "UPDATE_NETWORK_CONTROLS",
    target: `network:${patch.network}`,
    details: {
      network: patch.network,
      changes,
      written_keys: writes.map((w) => w.key),
      step_up_verified: needsStepUp,
    },
    ipAddress: ip,
    userAgent,
  });
  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_UPDATE_NETWORK_CONTROLS",
    ipAddress: ip,
    userAgent,
    severity: changes.some((c) => c.field === "chain_enabled" || c.field === "coin_enabled" || c.field === "confirmations")
      ? "warning"
      : "info",
    details: `Network controls changed: ${summary.join("; ")}.`.slice(0, 1000),
  });

  const view = await loadAdminNetworksView();
  return NextResponse.json({ updated: true, changes, summary, view });
}
