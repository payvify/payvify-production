import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  queryOne,
  withTransaction,
  type AmlScreenedAddressRow,
} from "@/lib/db";
import {
  getAmlEnforcementMode,
  listAmlScreenedAddresses,
  listRecentAmlEvents,
  setAmlEnforcementMode,
} from "@/lib/aml-screening";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import {
  extractClientIp,
  generateId,
  sanitizePlainText,
} from "@/lib/security";
import {
  isValidAddressForScope,
  normalizeAddressForAml,
} from "@/lib/address-validation";

const AddAmlAddressesSchema = z.object({
  addresses_input: z.string().min(25).max(20000),
  chain_scope: z
    .enum([
      "all",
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
    ])
    .default("all"),
  risk_category: z.enum(["sanctions", "exploit", "scam", "custom_block"]),
  reason: z.string().max(300).optional(),
});

const PatchAmlSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_mode"),
    enforcement_mode: z.enum(["strict", "flag_only", "disabled"]),
  }),
  z.object({
    action: z.literal("toggle_address"),
    id: z.string().min(3),
    is_active: z.boolean(),
  }),
]);

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const [enforcement_mode, addresses, events] = await Promise.all([
    getAmlEnforcementMode(),
    listAmlScreenedAddresses(),
    listRecentAmlEvents(120),
  ]);

  return NextResponse.json({
    enforcement_mode,
    addresses,
    events,
  });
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

  const parsed = AddAmlAddressesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Provide at least one valid EVM (0x...), Solana (Base58), or Bitcoin Mainnet address and risk category.",
      },
      { status: 400 }
    );
  }

  const rawTokens = parsed.data.addresses_input
    .split(/[\r\n,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const uniqueValid = Array.from(
    new Set(
      rawTokens
        .filter((addr) =>
          isValidAddressForScope(addr, parsed.data.chain_scope)
        )
        .map((addr) => normalizeAddressForAml(addr, parsed.data.chain_scope))
    )
  );

  if (uniqueValid.length === 0) {
    return NextResponse.json(
      {
        error:
          "No valid EVM (0x...), Solana (Base58), or Bitcoin Mainnet addresses found for the selected scope.",
      },
      { status: 400 }
    );
  }

  if (uniqueValid.length > 250) {
    return NextResponse.json(
      { error: "Import at most 250 addresses per batch." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const cleanReason = parsed.data.reason?.trim()
    ? sanitizePlainText(parsed.data.reason, 300)
    : null;

  await withTransaction(async (client) => {
    for (const addr of uniqueValid) {
      await client.query(
        `INSERT INTO aml_screened_addresses (
          id, address, chain_scope, risk_category, source, reason, is_active, created_at
        ) VALUES ($1, $2, $3, $4, 'admin_manual', $5, 1, $6)
        ON CONFLICT (address) DO UPDATE SET
          chain_scope = EXCLUDED.chain_scope,
          risk_category = EXCLUDED.risk_category,
          reason = COALESCE(EXCLUDED.reason, aml_screened_addresses.reason),
          is_active = 1`,
        [
          generateId("aml"),
          addr,
          parsed.data.chain_scope,
          parsed.data.risk_category,
          cleanReason,
          now,
        ]
      );
    }
  });

  const ip = extractClientIp(request.headers);
  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "AML_IMPORT_ADDRESSES",
    target: "aml_screened_addresses",
    details: {
      imported_count: uniqueValid.length,
      risk_category: parsed.data.risk_category,
      chain_scope: parsed.data.chain_scope,
      sample_address: uniqueValid[0],
    },
    ipAddress: ip,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_AML_ADDRESSES_IMPORTED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Imported ${uniqueValid.length} AML screened address(es) under category "${parsed.data.risk_category}".`,
  });

  return NextResponse.json({
    imported_count: uniqueValid.length,
    addresses: await listAmlScreenedAddresses(),
  });
}

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "AML_UPDATE",
    target: "aml_screening",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PatchAmlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid AML update payload." },
      { status: 400 }
    );
  }

  const ip = extractClientIp(request.headers);

  if (parsed.data.action === "set_mode") {
    await setAmlEnforcementMode(parsed.data.enforcement_mode);

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "AML_UPDATE_ENFORCEMENT_MODE",
      target: "system_settings:aml_enforcement_mode",
      details: { enforcement_mode: parsed.data.enforcement_mode },
      ipAddress: ip,
    });

    await logSecurityEvent({
      userId: guard.auth.user.id,
      eventType: "ADMIN_AML_MODE_UPDATED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity:
        parsed.data.enforcement_mode === "disabled" ? "warning" : "info",
      details: `Set AML enforcement mode to "${parsed.data.enforcement_mode}".`,
    });

    return NextResponse.json({
      updated: true,
      enforcement_mode: await getAmlEnforcementMode(),
    });
  }

  const row = await queryOne<AmlScreenedAddressRow>(
    "SELECT * FROM aml_screened_addresses WHERE id = $1",
    [parsed.data.id]
  );

  if (!row) {
    return NextResponse.json(
      { error: "Screened address entry not found." },
      { status: 404 }
    );
  }

  await execute(
    "UPDATE aml_screened_addresses SET is_active = $1 WHERE id = $2",
    [parsed.data.is_active ? 1 : 0, row.id]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "AML_TOGGLE_ADDRESS",
    target: row.address,
    details: { id: row.id, is_active: parsed.data.is_active },
    ipAddress: ip,
  });

  return NextResponse.json({
    updated: true,
    addresses: await listAmlScreenedAddresses(),
  });
}

export async function DELETE(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "AML_DELETE_ADDRESS",
    target: "aml_screened_addresses",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  const url = new URL(request.url);
  let targetId = url.searchParams.get("id")?.trim() || "";

  if (!targetId) {
    try {
      const body = (await request.json()) as { id?: string };
      targetId = body.id?.trim() || "";
    } catch {
      // Ignore empty body
    }
  }

  if (!targetId) {
    return NextResponse.json(
      { error: "Address entry id is required." },
      { status: 400 }
    );
  }

  const existing = await queryOne<AmlScreenedAddressRow>(
    "SELECT * FROM aml_screened_addresses WHERE id = $1",
    [targetId]
  );

  if (!existing) {
    return NextResponse.json({ error: "Entry not found." }, { status: 404 });
  }

  await execute("DELETE FROM aml_screened_addresses WHERE id = $1", [targetId]);

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "AML_DELETE_ADDRESS",
    target: existing.address,
    details: {
      id: existing.id,
      risk_category: existing.risk_category,
    },
    ipAddress: extractClientIp(request.headers),
  });

  return NextResponse.json({
    deleted: true,
    addresses: await listAmlScreenedAddresses(),
  });
}
