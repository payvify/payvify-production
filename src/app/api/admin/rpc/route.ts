import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  getEnabledChainKeysFromSettings,
  logAdminAudit,
  maskRpcUrl,
  query,
  queryOne,
  setSystemSetting,
  withTransaction,
  type RpcEndpointRow,
} from "@/lib/db";
import {
  invalidateRpcPoolCache,
  listSafeAdminRpcEndpoints,
} from "@/lib/rpc-manager";
import { invalidateRuntimeConfigCache } from "@/lib/runtime-config";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { encryptAesGcm, extractClientIp, generateId } from "@/lib/security";
import type { NetworkKey } from "@/lib/chains";

const MAX_ENDPOINTS_PER_CHAIN = 5;

// Every network has a failover pool. Litecoin is an Esplora REST API (like
// Bitcoin), Dogecoin a dogechain.com-compatible API, TRON a TRON HTTP API
// (wallet / walletsolidity).
const ChainKeySchema = z.enum([
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
  "base_sepolia",
]);

const RpcUrlSchema = z
  .string()
  .url("RPC URL must be a valid HTTP/HTTPS URL.")
  .refine(
    (v) => v.startsWith("https://") || v.startsWith("http://"),
    "Only http:// or https:// RPC endpoints are permitted."
  );

const CreateRpcEndpointSchema = z.object({
  chain_key: ChainKeySchema,
  label: z.string().min(2, "Label must be at least 2 characters.").max(80),
  url: RpcUrlSchema,
  priority: z.number().int().min(1).max(10).optional(),
  is_enabled: z.boolean().optional(),
});

const PatchRpcEndpointSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle"),
    id: z.string().min(4),
    is_enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("move_up"),
    id: z.string().min(4),
  }),
  z.object({
    action: z.literal("move_down"),
    id: z.string().min(4),
  }),
  z.object({
    action: z.literal("reset_cooldown"),
    id: z.string().min(4),
  }),
  z.object({
    action: z.literal("edit"),
    id: z.string().min(4),
    label: z.string().min(2).max(80).optional(),
    url: RpcUrlSchema.optional(),
    priority: z.number().int().min(1).max(10).optional(),
    is_enabled: z.boolean().optional(),
  }),
]);

async function normalizeChainPriorities(
  chainKey: NetworkKey,
  pinEndpointAtPriority?: { id: string; targetPriority: number }
): Promise<void> {
  const rows = await query<{ id: string }>(
    "SELECT id FROM rpc_endpoints WHERE chain_key = $1 ORDER BY priority ASC, created_at ASC",
    [chainKey]
  );

  if (pinEndpointAtPriority) {
    const currentIdx = rows.findIndex((r) => r.id === pinEndpointAtPriority.id);
    if (currentIdx !== -1) {
      const [item] = rows.splice(currentIdx, 1);
      const boundedIdx = Math.max(
        0,
        Math.min(rows.length, pinEndpointAtPriority.targetPriority - 1)
      );
      rows.splice(boundedIdx, 0, item);
    }
  }

  const now = new Date().toISOString();
  await withTransaction(async (client) => {
    for (let idx = 0; idx < rows.length; idx++) {
      await client.query(
        "UPDATE rpc_endpoints SET priority = $1, updated_at = $2 WHERE id = $3",
        [idx + 1, now, rows[idx].id]
      );
    }
  });
}

async function syncNonEvmSystemSettings(chainKey: NetworkKey): Promise<void> {
  if (chainKey !== "solana" && chainKey !== "bitcoin") return;

  const rows = await query<RpcEndpointRow>(
    "SELECT * FROM rpc_endpoints WHERE chain_key = $1 AND is_enabled = 1 ORDER BY priority ASC LIMIT 3",
    [chainKey]
  );

  if (chainKey === "solana") {
    const keys = [
      "solana_rpc_primary",
      "solana_rpc_secondary",
      "solana_rpc_tertiary",
    ] as const;
    for (let i = 0; i < keys.length; i++) {
      await setSystemSetting(keys[i], rows[i] ? rows[i].encrypted_url : "");
    }
  } else if (chainKey === "bitcoin") {
    const keys = ["bitcoin_api_primary", "bitcoin_api_secondary"] as const;
    for (let i = 0; i < keys.length; i++) {
      await setSystemSetting(keys[i], rows[i] ? rows[i].encrypted_url : "");
    }
  }
}

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const [endpoints, enabled_chains] = await Promise.all([
    listSafeAdminRpcEndpoints(),
    getEnabledChainKeysFromSettings(),
  ]);

  return NextResponse.json({
    endpoints,
    enabled_chains,
  });
}

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "RPC_ENDPOINT_CREATE",
    target: "rpc_endpoints",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = CreateRpcEndpointSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid RPC endpoint payload.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const countRow = await queryOne<{ c: number }>(
    "SELECT COUNT(*)::int AS c FROM rpc_endpoints WHERE chain_key = $1",
    [parsed.data.chain_key]
  );
  const existingCount = Number(countRow?.c ?? 0);

  if (existingCount >= MAX_ENDPOINTS_PER_CHAIN) {
    return NextResponse.json(
      {
        error: `Maximum of ${MAX_ENDPOINTS_PER_CHAIN} RPC endpoints per network reached for ${parsed.data.chain_key}. Remove an unused endpoint first.`,
      },
      { status: 400 }
    );
  }

  const cleanUrl = parsed.data.url.trim();
  const encryptedUrl = encryptAesGcm(cleanUrl);
  const id = generateId("rpc");
  const now = new Date().toISOString();
  const initialPriority = parsed.data.priority ?? existingCount + 1;
  const enabledFlag = parsed.data.is_enabled === false ? 0 : 1;

  await execute(
    `INSERT INTO rpc_endpoints (
      id, chain_key, label, encrypted_url, priority, is_enabled,
      status, failure_count, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'healthy', 0, $7, $8)`,
    [
      id,
      parsed.data.chain_key,
      parsed.data.label.trim(),
      encryptedUrl,
      initialPriority,
      enabledFlag,
      now,
      now,
    ]
  );

  await normalizeChainPriorities(
    parsed.data.chain_key,
    parsed.data.priority ? { id, targetPriority: parsed.data.priority } : undefined
  );
  await syncNonEvmSystemSettings(parsed.data.chain_key);
  invalidateRpcPoolCache(parsed.data.chain_key);
  invalidateRuntimeConfigCache();

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "ADD_RPC",
    target: `${parsed.data.chain_key}:${id}`,
    details: {
      chain_key: parsed.data.chain_key,
      label: parsed.data.label.trim(),
      masked_url: maskRpcUrl(cleanUrl),
      priority: initialPriority,
      is_enabled: enabledFlag === 1,
    },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json(
    {
      created: true,
      id,
      endpoints: await listSafeAdminRpcEndpoints(),
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "RPC_ENDPOINT_UPDATE",
    target: "rpc_endpoints",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PatchRpcEndpointSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid RPC update action.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const row = await queryOne<RpcEndpointRow>(
    "SELECT * FROM rpc_endpoints WHERE id = $1",
    [parsed.data.id]
  );

  if (!row) {
    return NextResponse.json(
      { error: "RPC endpoint not found." },
      { status: 404 }
    );
  }

  const now = new Date().toISOString();
  let maskedEditedUrl: string | undefined;

  if (parsed.data.action === "toggle") {
    await execute(
      "UPDATE rpc_endpoints SET is_enabled = $1, updated_at = $2 WHERE id = $3",
      [parsed.data.is_enabled ? 1 : 0, now, row.id]
    );
  } else if (parsed.data.action === "reset_cooldown") {
    await execute(
      `UPDATE rpc_endpoints
       SET status = 'healthy',
           failure_count = 0,
           cooldown_until = NULL,
           last_error = NULL,
           updated_at = $1
       WHERE id = $2`,
      [now, row.id]
    );
  } else if (parsed.data.action === "edit") {
    const nextLabel = parsed.data.label?.trim() || row.label;
    const nextEnabled =
      parsed.data.is_enabled !== undefined
        ? parsed.data.is_enabled
          ? 1
          : 0
        : Number(row.is_enabled);

    if (parsed.data.url && parsed.data.url.trim()) {
      const cleanNewUrl = parsed.data.url.trim();
      maskedEditedUrl = maskRpcUrl(cleanNewUrl);
      const nextEncrypted = encryptAesGcm(cleanNewUrl);
      await execute(
        `UPDATE rpc_endpoints
         SET label = $1,
             encrypted_url = $2,
             is_enabled = $3,
             status = 'healthy',
             failure_count = 0,
             cooldown_until = NULL,
             last_error = NULL,
             updated_at = $4
         WHERE id = $5`,
        [nextLabel, nextEncrypted, nextEnabled, now, row.id]
      );
    } else {
      await execute(
        `UPDATE rpc_endpoints
         SET label = $1,
             is_enabled = $2,
             updated_at = $3
         WHERE id = $4`,
        [nextLabel, nextEnabled, now, row.id]
      );
    }

    if (parsed.data.priority !== undefined) {
      await normalizeChainPriorities(row.chain_key, {
        id: row.id,
        targetPriority: parsed.data.priority,
      });
    }
  } else if (
    parsed.data.action === "move_up" ||
    parsed.data.action === "move_down"
  ) {
    const chainRows = await query<{ id: string }>(
      "SELECT id FROM rpc_endpoints WHERE chain_key = $1 ORDER BY priority ASC, created_at ASC",
      [row.chain_key]
    );

    const idx = chainRows.findIndex((r) => r.id === row.id);
    const swapIdx = parsed.data.action === "move_up" ? idx - 1 : idx + 1;

    if (idx !== -1 && swapIdx >= 0 && swapIdx < chainRows.length) {
      const temp = chainRows[idx];
      chainRows[idx] = chainRows[swapIdx];
      chainRows[swapIdx] = temp;

      await withTransaction(async (client) => {
        for (let orderIdx = 0; orderIdx < chainRows.length; orderIdx++) {
          await client.query(
            "UPDATE rpc_endpoints SET priority = $1, updated_at = $2 WHERE id = $3",
            [orderIdx + 1, now, chainRows[orderIdx].id]
          );
        }
      });
    }
  }

  await syncNonEvmSystemSettings(row.chain_key);
  invalidateRpcPoolCache(row.chain_key);
  invalidateRuntimeConfigCache();

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: parsed.data.action === "edit" ? "EDIT_RPC" : "UPDATE_RPC",
    target: `${row.chain_key}:${row.id}`,
    details: {
      rpc_action: parsed.data.action,
      label:
        parsed.data.action === "edit" && parsed.data.label
          ? parsed.data.label.trim()
          : row.label,
      masked_url: maskedEditedUrl,
      priority:
        parsed.data.action === "edit" ? parsed.data.priority : undefined,
      is_enabled:
        parsed.data.action === "toggle"
          ? parsed.data.is_enabled
          : parsed.data.action === "edit"
            ? parsed.data.is_enabled
            : undefined,
    },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({
    updated: true,
    endpoints: await listSafeAdminRpcEndpoints(),
  });
}

export async function DELETE(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "RPC_ENDPOINT_DELETE",
    target: "rpc_endpoints",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json(
      { error: "Missing id query parameter." },
      { status: 400 }
    );
  }

  const row = await queryOne<RpcEndpointRow>(
    "SELECT * FROM rpc_endpoints WHERE id = $1",
    [id]
  );

  if (!row) {
    return NextResponse.json(
      { error: "RPC endpoint not found." },
      { status: 404 }
    );
  }

  await execute("DELETE FROM rpc_endpoints WHERE id = $1", [row.id]);
  await normalizeChainPriorities(row.chain_key);
  await syncNonEvmSystemSettings(row.chain_key);
  invalidateRpcPoolCache(row.chain_key);
  invalidateRuntimeConfigCache();

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "DELETE_RPC",
    target: `${row.chain_key}:${row.id}`,
    details: {
      chain_key: row.chain_key,
      label: row.label,
    },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({
    deleted: true,
    endpoints: await listSafeAdminRpcEndpoints(),
  });
}
