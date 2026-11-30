import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  queryOne,
  type UserRow,
  type MerchantRow,
} from "@/lib/db";
import {
  CheckoutPausedError,
  createInvoiceForMerchant,
  serializeInvoiceForApi,
} from "@/lib/invoices";
import { extractClientIp, sanitizePlainText } from "@/lib/security";

const PublicProfilePaySchema = z.object({
  amount: z
    .number({ error: "Enter a valid USD amount" })
    .min(0.1, "Payment amount is below minimum threshold")
    .max(10000000, "Maximum payment amount exceeded"),
  currency: z.enum(["USDC", "USDT", "EURC", "SOL", "BTC", "ETH", "POL", "BNB", "LTC", "DOGE", "TRX"]),
  network: z.enum([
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
  ]),
  note: z.string().max(180).optional().or(z.literal("")),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ username: string }> }
) {
  const { username } = await context.params;
  const cleanUsername = decodeURIComponent(username).replace(/^@/, "").trim();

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

  const cleanNote = parsed.data.note?.trim()
    ? sanitizePlainText(parsed.data.note, 180)
    : `Direct Profile Payment to @${user.username}`;

  try {
    const { invoice, responsePayload } = await createInvoiceForMerchant(
      primaryStore,
      {
        amount: parsed.data.amount,
        currency: parsed.data.currency,
        network: parsed.data.network,
        order_id: `PROFILE-${Date.now().toString(36).toUpperCase()}`,
        description: cleanNote,
        success_url: `${baseUrl}/@${encodeURIComponent(user.username)}`,
        metadata: {
          source: "public_freelancer_profile",
          freelancer_username: user.username,
          payer_note: cleanNote,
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
    if (err instanceof CheckoutPausedError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Unable to initialize freelancer checkout.",
      },
      { status: 400 }
    );
  }
}
