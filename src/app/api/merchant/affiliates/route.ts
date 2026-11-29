import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser, verifyOtpChallenge } from "@/lib/auth-server";
import { deferTask } from "@/lib/defer";
import { notifyPayoutWalletsChanged } from "@/lib/telegram-notify";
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
  /** Required to change the address on an account with 2FA (wallet lock). */
  wallet_lock_otp: z.string().max(12).optional(),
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

  // The payout address is where referral earnings are sent: changing it is
  // guarded like the store payout wallets (wallet-lock code with 2FA, alert).
  const currentAddress = (auth.user.affiliate_payout_address || "").trim();
  const addressChanged =
    parsed.data.payout_address.trim() !== currentAddress ||
    (currentAddress !== "" && parsed.data.payout_chain !== auth.user.affiliate_payout_chain);
  if (
    addressChanged &&
    currentAddress !== "" &&
    (Number(auth.user.two_fa_enabled) === 1 || auth.user.role === "super_admin")
  ) {
    if (!parsed.data.wallet_lock_otp) {
      return NextResponse.json(
        {
          error: "2FA wallet lock: changing the payout address needs a fresh 6-digit code.",
          requires_wallet_otp: true,
        },
        { status: 403 }
      );
    }
    const otpCheck = await verifyOtpChallenge({
      userId: auth.user.id,
      purpose: "wallet_lock",
      code: parsed.data.wallet_lock_otp,
    });
    if (!otpCheck.valid) {
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "AFFILIATE_WALLET_LOCK_REJECTED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "warning",
        details: `Rejected affiliate payout address change: ${otpCheck.error}`,
      });
      return NextResponse.json(
        { error: otpCheck.error || "Invalid wallet-lock code." },
        { status: 403 }
      );
    }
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

  if (addressChanged && currentAddress !== "") {
    const changeAgent = request.headers.get("user-agent");
    deferTask("notify-affiliate-wallet-changed", () =>
      notifyPayoutWalletsChanged({
        userId: auth.user.id,
        storeName: "Affiliate payouts",
        ip,
        userAgent: changeAgent,
      })
    );
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "AFFILIATE_PAYOUT_WALLET_UPDATED",
      ipAddress: ip,
      userAgent: changeAgent,
      severity: "warning",
      details: `Affiliate payout address changed to ${parsed.data.payout_chain}.`,
    });
  }

  return NextResponse.json({
    ok: true,
    affiliate: await getMerchantAffiliateDashboardView(auth.user.id),
  });
}
