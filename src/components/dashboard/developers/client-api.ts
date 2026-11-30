/**
 * JSON calls from the Developers and Security pages to the merchant API.
 * A network failure comes back as an error result, never as a thrown error.
 */

export interface ApiResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown> & { error?: string; code?: string; message?: string };
}

export async function sendJson(
  url: string,
  method: "POST" | "PUT" | "PATCH",
  body: Record<string, unknown>
): Promise<ApiResult> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as ApiResult["data"];
    return { ok: res.ok, status: res.status, data };
  } catch {
    return {
      ok: false,
      status: 0,
      data: { error: "Network error: check your connection and try again." },
    };
  }
}

/** The error sentence of a failed call. */
export function errorText(result: ApiResult, fallback: string): string {
  const text = typeof result.data.error === "string" ? result.data.error.trim() : "";
  if (text) return text;
  return result.status ? `${fallback} (HTTP ${result.status}).` : fallback;
}

/**
 * Sends a one-time code to the account's Telegram chat (the same code that
 * confirms payout wallet changes). Valid 5 minutes, one use.
 */
export async function requestOneTimeCode(): Promise<{ ok: boolean; text: string }> {
  const result = await sendJson("/api/merchant/security", "POST", { action: "request_wallet_lock_otp" });
  if (!result.ok) return { ok: false, text: errorText(result, "The code could not be sent") };
  return {
    ok: true,
    text:
      typeof result.data.message === "string" && result.data.message
        ? result.data.message
        : "Code sent to your Telegram chat. It is valid for 5 minutes.",
  };
}
