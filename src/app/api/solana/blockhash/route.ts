import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/db";
import { extractClientIp } from "@/lib/security";
import { getLatestSolanaBlockhash } from "@/lib/solana-verifier";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`sol_bh:${ip}`, 90, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429 }
    );
  }

  try {
    const latest = await getLatestSolanaBlockhash();
    return NextResponse.json(latest);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Solana RPC blockhash lookup failed.",
      },
      { status: 502 }
    );
  }
}
