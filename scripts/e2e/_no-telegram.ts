// Imported first by the end-to-end scripts: any call to the Telegram Bot API or
// to the Resend email API is answered locally, so a test can never send a real
// alert, notification or email. Intercepted emails are kept, without the API
// key, in globalThis.__payvifyInterceptedEmails for the scripts that check them;
// a script can set globalThis.__payvifyResendResponder to answer differently.
//
// The database these scripts use is the live one, already set up. The
// application's start-up schema work (CREATE / ALTER TABLE) is skipped: run
// inside a test's transaction it would hold locks on tables production is
// using until the test ends.
(globalThis as { __payvifyDbReady?: boolean }).__payvifyDbReady = true;

type InterceptedEmail = {
  url: string;
  headers: Record<string, string>;
  hasAuthorization: boolean;
  body: Record<string, unknown> | null;
};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = typeof input === "string" ? input : (input as { url?: string })?.url || String(input);
  if (url.includes("api.telegram.org")) {
    return new Response(JSON.stringify({ ok: true, result: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (url.includes("api.resend.com")) {
    const g = globalThis as {
      __payvifyInterceptedEmails?: InterceptedEmail[];
      __payvifyResendResponder?: (email: InterceptedEmail) => Response;
    };
    const store = (g.__payvifyInterceptedEmails ||= []);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const hasAuthorization = typeof headers.authorization === "string" && headers.authorization.length > 10;
    delete headers.authorization;
    let body: Record<string, unknown> | null = null;
    try {
      body = init?.body ? JSON.parse(String(init.body)) : null;
    } catch {
      body = null;
    }
    const email: InterceptedEmail = { url, headers, hasAuthorization, body };
    store.push(email);
    if (typeof g.__payvifyResendResponder === "function") return g.__payvifyResendResponder(email);
    return new Response(JSON.stringify({ id: `e2e-email-${store.length}` }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return realFetch(input as RequestInfo, init);
}) as typeof fetch;
export {};
