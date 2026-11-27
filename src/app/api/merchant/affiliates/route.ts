import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { checkRateLimit, logSecurityEvent } from "@/lib/db";
import { extractClientIp } from "@/lib/security";
import {
  getMerchantAffiliateDashboardView,
  validateAndSaveAffiliatePayoutSettings,
} from "@/lib/affiliates";

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json(
    await getMerchantAffiliateDashboardView(auth.user.id)
  );
}

const PayoutConfigSchema = z.object({
  payout_chain: z.enum(["base", "polygon", "arbitrum", "bsc", "solana"]),
  payout_token: z.enum(["USDC", "USDT"]),
  payout_address: z.string().max(128),
});

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`aff_payout_cfg:${auth.user.id}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many configuration updates. Please wait a moment." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = PayoutConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid affiliate payout parameters." },
      { status: 400 }
    );
  }

  const res = await validateAndSaveAffiliatePayoutSettings({
    userId: auth.user.id,
    chain: parsed.data.payout_chain,
    token: parsed.data.payout_token,
    address: parsed.data.payout_address,
  });

  if (!res.ok) {
    if (res.code === "AML_ADDRESS_BLOCKED") {
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "AFFILIATE_AML_PAYOUT_WALLET_BLOCKED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "critical",
        details: `Blocked affiliate payout wallet save for ${auth.user.username} on ${parsed.data.payout_chain}.`,
      });
      return NextResponse.json(
        { error: res.error, code: res.code },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: res.error, code: res.code },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    affiliate: await getMerchantAffiliateDashboardView(auth.user.id),
  });
}
