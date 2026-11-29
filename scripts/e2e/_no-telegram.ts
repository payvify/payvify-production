// Imported first by the end-to-end scripts: any call to the Telegram Bot API is
// answered locally, so a test can never send a real alert or notification.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = typeof input === "string" ? input : (input as { url?: string })?.url || String(input);
  if (url.includes("api.telegram.org")) {
    return new Response(JSON.stringify({ ok: true, result: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return realFetch(input as RequestInfo, init);
}) as typeof fetch;
export {};
