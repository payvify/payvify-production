import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/db";
import { getMerchantContext } from "@/lib/merchant-scope";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { getEurUsdRate } from "@/lib/price-feed";
import {
  PAYMENT_LINK_MAX_AMOUNT,
  PAYMENT_LINK_NOTE_MAX,
  buildPaymentLink,
  normalizePaymentLinkAmount,
  normalizePaymentLinkCoin,
  normalizePaymentLinkNote,
} from "@/lib/payment-links";
import { listStoreRails } from "@/app/dashboard/links/store-rails";
import { formatLinkAmount, railLabel } from "@/components/dashboard/links/link-format";

export const dynamic = "force-dynamic";

/**
 * POST /api/merchant/payment-links: builds a payment link to the signed-in
 * merchant's public page (/@username). Nothing is stored: a locked link is
 * signed (see src/lib/payment-links.ts) and an editable one is a plain URL,
 * so links never expire and need no database row.
 *
 * Body: { amount?: number | null, currency?: "USD" | "EUR",
 *         allow_custom_amount?: boolean, note?: string, coin?: "" | "network:CURRENCY" }
 * 201: { url, locked, amount, currency, note, coin, coin_label }
 */

const CreatePaymentLinkSchema = z.object({
  amount: z
    .number({ error: "Enter the amount as a number." })
    .positive("Enter an amount above zero.")
    .max(PAYMENT_LINK_MAX_AMOUNT, "That amount is too large.")
    .nullable()
    .optional(),
  currency: z.enum(["USD", "EUR"], { error: "Choose USD or EUR." }).optional(),
  allow_custom_amount: z.boolean().optional(),
  note: z
    .string()
    .max(PAYMENT_LINK_NOTE_MAX, `Keep "What is it for?" to ${PAYMENT_LINK_NOTE_MAX} characters.`)
    .optional(),
  coin: z.string().max(40).optional(),
});

function jsonError(error: string, status: number, code?: string) {
  return NextResponse.json(code ? { error, code } : { error }, { status });
}

export async function POST(request: Request) {
  const ctx = await getMerchantContext();
  if (!ctx) return jsonError("Sign in to create payment links.", 401);

  const rl = await checkRateLimit(`payment_link_create:${ctx.auth.user.id}`, 60, 10 * 60_000);
  if (!rl.allowed) {
    return jsonError("Too many links in a short time. Try again in a few minutes.", 429, "RATE_LIMITED");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON body.", 400);
  }
  const parsed = CreatePaymentLinkSchema.safeParse(body);
  if (!parsed.success) {
    const first =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] || "Check the link details.";
    return jsonError(String(first), 400, "VALIDATION_FAILED");
  }

  const input = parsed.data;
  const locked = !input.allow_custom_amount;
  const currency = input.currency ?? "USD";
  const amount =
    input.amount === null || input.amount === undefined
      ? null
      : normalizePaymentLinkAmount(input.amount);
  if (input.amount !== null && input.amount !== undefined && amount === null) {
    return jsonError("Enter an amount of at least 0.01.", 400, "VALIDATION_FAILED");
  }
  if (locked && amount === null) {
    return jsonError(
      'Enter an amount, or tick "Let the customer change the amount".',
      400,
      "AMOUNT_REQUIRED"
    );
  }

  const rawCoin = (input.coin || "").trim();
  const coin = normalizePaymentLinkCoin(rawCoin);
  if (rawCoin && rawCoin.toLowerCase() !== "any" && !coin) {
    return jsonError("Choose one of the coins in the list.", 400, "UNKNOWN_COIN");
  }
  const note = normalizePaymentLinkNote(input.note ?? "");

  // The public page is paid into the account's first store.
  const store = ctx.stores[0];
  if (!store) {
    return jsonError(
      "Create a store with a payout wallet first: your public page is paid into your first store.",
      400,
      "NO_STORE"
    );
  }

  const [rails, runtime] = await Promise.all([
    listStoreRails(store, ctx.auth.user.id),
    getRuntimeConfig(),
  ]);
  const rail = coin ? rails.find((r) => r.key === coin) : undefined;
  if (coin) {
    if (!rail) return jsonError("Choose one of the coins in the list.", 400, "UNKNOWN_COIN");
    if (!rail.available) {
      return jsonError(
        `${rail.label} cannot be used yet. ${rail.reason ?? ""}`.trim(),
        400,
        "COIN_UNAVAILABLE"
      );
    }
  } else if (!rails.some((r) => r.available)) {
    return jsonError(
      `Your store "${store.name}" cannot take payments in any coin yet. Add a payout wallet on the dashboard home first.`,
      400,
      "NO_COIN_AVAILABLE"
    );
  }

  // Refuse an amount the payment would be refused for, when it can be told now.
  if (amount !== null) {
    let usdValue: number | null = amount;
    if (currency === "EUR") {
      try {
        usdValue = amount * (await getEurUsdRate());
      } catch {
        usdValue = null; // checked again when the customer pays
      }
    }
    const minUsd = rail ? rail.minUsd : runtime.minInvoiceUsd;
    const maxUsd = rail ? rail.maxUsd : runtime.maxInvoiceUsd;
    if (usdValue !== null && usdValue + 1e-9 < minUsd) {
      return jsonError(
        `The smallest payment${rail ? ` in ${rail.label}` : ""} is ${formatLinkAmount(minUsd, "USD")}.`,
        400,
        "AMOUNT_TOO_SMALL"
      );
    }
    if (usdValue !== null && usdValue - 1e-9 > maxUsd) {
      return jsonError(
        `The largest payment${rail ? ` in ${rail.label}` : ""} is ${formatLinkAmount(maxUsd, "USD")}.`,
        400,
        "AMOUNT_TOO_LARGE"
      );
    }
  }

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/+$/, "");
  let url: string;
  try {
    url = buildPaymentLink({
      baseUrl,
      username: ctx.auth.user.username,
      amount,
      currency,
      note,
      coin,
      locked,
    });
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "The link could not be built.", 400);
  }

  return NextResponse.json(
    {
      url,
      locked,
      amount,
      currency,
      note,
      coin,
      coin_label: coin ? railLabel(coin) : "All coins on my store",
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
