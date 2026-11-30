import { NextResponse, type NextRequest } from "next/server";

/**
 * Marks checkout requests so the root layout can render them without the
 * site's header, footer and ad banner: a payment page shows only the payment
 * (and, for a white-label store, only the store's branding). Runs on /pay/*
 * only; any value a client sends in this header is replaced.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-payvify-checkout", "1");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/pay/:path*"],
};
