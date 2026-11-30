import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { checkRateLimit, execute } from "@/lib/db";
import { parseTourState } from "@/lib/tour-state";

const TourSchema = z.object({
  area: z.enum(["dashboard", "admin"]),
  dismissed: z.boolean(),
});

/** Saves "Don't show again" for the guided tour on the account, so it holds on every device. */
export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rl = await checkRateLimit(`tour_pref:${auth.user.id}`, 30, 60 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = TourSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (parsed.data.area === "admin" && auth.user.role !== "super_admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const state = parseTourState(auth.user.guided_tour_state);
  state[parsed.data.area] = parsed.data.dismissed ? "dismissed" : "active";
  await execute("UPDATE users SET guided_tour_state = $1 WHERE id = $2", [JSON.stringify(state), auth.user.id]);
  return NextResponse.json({ ok: true, state });
}
