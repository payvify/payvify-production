import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  queryOne,
  type UserRow,
  type MerchantRow,
} from "@/lib/db";
import { createInvoiceForMerchant, serializeInvoiceForApi } from "@/lib/invoices";
import { ALL_SUPPORTED_NETWORKS } from "@/lib/chain-constants";
import { railKey } from "@/lib/rail-controls";
import {
  normalizePaymentLinkNote,
  publicPayErrorResponse,
  verifyPaymentLink,
} from "@/lib/payment-links";
import { PAYMENT_LINK_CHANGED_MESSAGE } from "@/components/dashboard/links/link-format";
import { extractClientIp } from "@/lib/security";

/**
 * POST /api/public/pay/{username}: a payer on the public page /@username
 * starts a payment.
 *
 * Body: { amount, amount_currency?: "USD" | "EUR", network?, currency?, note?, sig? }
 * - With both network and currency the invoice is fixed to that coin and
 *   network; with neither, the payer chooses on /pay/{invoice_id}.
 * - `sig` is present when the page was opened from a locked payment link;
 *   the submitted amount, currency, note and coin must be the ones it signs.
 *   The invoice's metadata says whether it did (`amount_locked`).
 *
 * Anyone can call this route, so errors go through publicPayErrorResponse:
 * refusals written for payers keep their text and code, and database or
 * network failures become a generic 500 that is logged on the server.
 */

const COINS = ["USDC", "USDT", "EURC", "SOL", "BTC", "ETH", "POL", "BNB", "LTC", "DOGE", "TRX"] as const;
const NETWORKS = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "base_sepolia",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
] as const;

const PublicProfilePaySchema = z
  .object({
    amount: z
      .number({ error: "Enter a valid amount" })
      .min(0.1, "Payment amount is below minimum threshold")
      .max(10000000, "Maximum payment amount exceeded"),
    amount_currency: z.enum(["USD", "EUR"], { error: "Choose USD or EUR" }).optional(),
    currency: z.enum(COINS).optional(),
    network: z.enum(NETWORKS).optional(),
    note: z.string().max(180).optional().or(z.literal("")),
    sig: z.string().max(200).optional().or(z.literal("")),
  })
  .superRefine((val, ctx) => {
    if (Boolean(val.network) !== Boolean(val.currency)) {
      ctx.addIssue({
        code: "custom",
        path: ["currency"],
        message: "Choose a coin together with its network.",
      });
      return;
    }
    if (val.network && val.currency) {
      const net = ALL_SUPPORTED_NETWORKS[val.network];
      if (!net.supportedCurrencies.includes(val.currency)) {
        ctx.addIssue({
          code: "custom",
          path: ["currency"],
          message: `${val.currency} is not available on ${net.name}.`,
        });
      }
    }
  });

export async function POST(
  request: Request,
  context: { params: Promise<{ username: string }> }
) {
  const { username } = await context.params;
  let cleanUsername = username;
  try {
    cleanUsername = decodeURIComponent(username);
  } catch {
    // keep the raw segment
  }
  cleanUsername = cleanUsername.replace(/^@/, "").trim();

  // Used in the answer to an error: the account's own username once it is
  // known (never the raw URL segment), and whether the payer chose a coin.
  let payee = "";
  let coin = "";
  try {
    const ip = extractClientIp(request.headers);
    const rl = await checkRateLimit(`pub_pay:${ip}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Try again in a minute." },
        { status: 429 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = PublicProfilePaySchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue =
        Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
        "Invalid payment details.";
      return NextResponse.json({ error: firstIssue }, { status: 400 });
    }

    const user = await queryOne<UserRow>(
      "SELECT * FROM users WHERE LOWER(username) = LOWER($1) AND status = 'active' LIMIT 1",
      [cleanUsername]
    );

    if (!user) {
      return NextResponse.json(
        { error: "Freelancer profile not found or inactive." },
        { status: 404 }
      );
    }
    payee = user.username;

    const amountCurrency = parsed.data.amount_currency ?? "USD";
    coin =
      parsed.data.network && parsed.data.currency
        ? railKey(parsed.data.network, parsed.data.currency)
        : "";
    const note = normalizePaymentLinkNote(parsed.data.note ?? "");
    const sig = (parsed.data.sig || "").trim();
    const amountLocked = sig.length > 0;
    if (
      amountLocked &&
      !verifyPaymentLink({
        username: user.username,
        amount: parsed.data.amount,
        currency: amountCurrency,
        note,
        coin,
        sig,
      })
    ) {
      return NextResponse.json(
        { error: PAYMENT_LINK_CHANGED_MESSAGE, code: "PAYMENT_LINK_CHANGED" },
        { status: 400 }
      );
    }

    const primaryStore = await queryOne<MerchantRow>(
      "SELECT * FROM merchants WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1",
      [user.id]
    );

    if (!primaryStore) {
      return NextResponse.json(
        { error: "Freelancer payout wallet is not configured." },
        { status: 400 }
      );
    }

    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
    ).replace(/\/$/, "");

    const description = note || `Direct Profile Payment to @${user.username}`;

    const { invoice, responsePayload } = await createInvoiceForMerchant(
      primaryStore,
      {
        amount: parsed.data.amount,
        amount_currency: amountCurrency,
        ...(parsed.data.network && parsed.data.currency
          ? { network: parsed.data.network, currency: parsed.data.currency }
          : {}),
        order_id: `PROFILE-${Date.now().toString(36).toUpperCase()}`,
        description,
        success_url: `${baseUrl}/@${encodeURIComponent(user.username)}`,
        metadata: {
          source: "public_freelancer_profile",
          freelancer_username: user.username,
          payer_note: description,
          amount_locked: amountLocked,
        },
      }
    );

    return NextResponse.json(
      {
        payment_url: responsePayload.payment_url,
        invoice: await serializeInvoiceForApi(invoice, `@${user.username}`),
      },
      { status: 201 }
    );
  } catch (err) {
    const { status, body, internal } = publicPayErrorResponse(err, {
      username: payee,
      coinChosen: coin !== "",
    });
    if (internal) {
      const code =
        err && typeof err === "object" && typeof (err as { code?: unknown }).code === "string"
          ? ` [${(err as { code: string }).code}]`
          : "";
      console.error(
        `[Payvify public pay] Could not start a payment${payee ? ` to @${payee}` : ""}${code}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
    return NextResponse.json(body, { status });
  }
}
