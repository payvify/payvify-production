import { NextResponse } from "next/server";
import { getUsdDisplayRates } from "@/lib/fiat-rates";

/**
 * Exchange rates against the US dollar, used by the checkout to show an
 * invoice's value in the buyer's currency. Display only. Empty when no source
 * can be reached: the checkout then shows the dollar value alone.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await getUsdDisplayRates();
  return NextResponse.json(
    {
      base: "USD",
      rates: result?.rates ?? {},
      updated_at: result?.fetchedAt ?? null,
      available: Boolean(result),
    },
    {
      headers: {
        // Rates move slowly; the CDN can share one answer for ten minutes.
        "Cache-Control": result
          ? "public, max-age=300, s-maxage=600, stale-while-revalidate=300"
          : "no-store",
      },
    }
  );
}
