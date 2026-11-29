import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/db";
import {
  extractIncomingMessage,
  handleTelegramUpdate,
  isAuthenticTelegramRequest,
} from "@/lib/telegram-hub";

/**
 * Telegram calls this URL with every message sent to the bot. Telegram includes
 * the secret we gave it when registering the webhook; any request without it is
 * refused, so nobody else can feed the bot fake messages (and, through a stolen
 * link, attach their chat to someone's account).
 */

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  const authentic = await isAuthenticTelegramRequest(
    request.headers.get("x-telegram-bot-api-secret-token")
  );
  if (!authentic) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: true });
  }
  let update: unknown;
  try {
    update = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }

  const msg = extractIncomingMessage(update);
  if (msg) {
    const limiter = await checkRateLimit(`tg_update:${msg.chatId}`, 30, 60_000);
    if (limiter.allowed) {
      try {
        await handleTelegramUpdate(update);
      } catch (err) {
        console.error(
          "[Payvify] Telegram update failed:",
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  // Always acknowledge, or Telegram keeps retrying the same update.
  return NextResponse.json({ ok: true });
}
