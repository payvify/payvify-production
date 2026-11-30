import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, logAdminAudit } from "@/lib/db";
import {
  listSafeAdminRpcEndpoints,
  testAllRpcEndpoints,
  testSingleRpcEndpoint,
} from "@/lib/rpc-manager";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";

export const maxDuration = 60;

const TestRpcSchema = z.object({
  id: z.string().min(4).optional(),
  chain_key: z
    .enum([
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
    .optional(),
});

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      body = JSON.parse(raw);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = TestRpcSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid RPC test parameters." },
      { status: 400 }
    );
  }

  // Each test calls the provider; a sweep calls every endpoint.
  const limit = await checkRateLimit(`admin_rpc_test:${guard.auth.user.id}`, 30, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many endpoint tests in a short time. Wait a minute and try again." },
      { status: 429 }
    );
  }

  try {
    const results = parsed.data.id
      ? [await testSingleRpcEndpoint(parsed.data.id)]
      : await testAllRpcEndpoints(parsed.data.chain_key);

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TEST_RPC",
      target: parsed.data.id || parsed.data.chain_key || "all_networks",
      details: {
        tested_count: results.length,
        healthy_count: results.filter((r) => r.ok).length,
      },
      ipAddress: extractClientIp(request.headers),
    });

    return NextResponse.json({
      results,
      endpoints: await listSafeAdminRpcEndpoints(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to test RPC endpoint.",
      },
      { status: 400 }
    );
  }
}
