/**
 * Removes secrets from text before a suite prints it or writes it to the
 * report: the values of sensitive environment variables, key and token
 * formats this platform uses, and the path and query of any URL whose host is
 * not a known keyless public endpoint (RPC providers carry API keys there).
 *
 * The values themselves are never printed, logged or stored anywhere; they
 * are only compared against the text.
 *
 * Pure apart from reading `process.env` when no environment is passed.
 */

/** Environment variable names whose values must never reach a report. */
const SENSITIVE_ENV_NAME =
  /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|PIN|PRIVATE|DATABASE_URL|POSTGRES|CONNECTION|RPC_URL|RPC_|API_URL|CERT|DSN|WEBHOOK|SALT|MNEMONIC|SEED|CREDENTIAL|AUTH)/i;

/** Values shorter than this are not treated as secrets (too many false hits). */
const MIN_SECRET_LENGTH = 8;

/** Always redacted, however short: a short PIN is still the PIN. */
const ALWAYS_SECRET_NAMES = new Set(["ADMIN_MASTER_PIN", "JWT_SECRET", "MASTER_ENCRYPTION_KEY", "CRON_SECRET"]);

/**
 * Hosts whose full URLs may be shown: the site itself, local addresses and the
 * public, keyless endpoints the application falls back to. Any other host is
 * shown as `scheme://host/...`, because providers put API keys in the path or
 * the query string.
 */
export const KEYLESS_PUBLIC_HOSTS: readonly string[] = [
  "payvify.io",
  "www.payvify.io",
  "localhost",
  "127.0.0.1",
  "mainnet.base.org",
  "sepolia.base.org",
  "arb1.arbitrum.io",
  "bsc-dataseed.binance.org",
  "polygon.drpc.org",
  "base.drpc.org",
  "arbitrum.drpc.org",
  "1rpc.io",
  "api.mainnet-beta.solana.com",
  "mempool.space",
  "blockstream.info",
  "litecoinspace.org",
  "dogechain.com",
  "api.trongrid.io",
  "api.coinbase.com",
  "api.kraken.com",
  "api.coingecko.com",
  "api.binance.com",
  "api.frankfurter.app",
  "open.er-api.com",
];

/** Suffixes of keyless public hosts (PublicNode serves every chain keyless). */
const KEYLESS_PUBLIC_HOST_SUFFIXES: readonly string[] = [".publicnode.com"];

export function isKeylessPublicHost(host: string, extraHosts: readonly string[] = []): boolean {
  const h = host.toLowerCase();
  if (KEYLESS_PUBLIC_HOSTS.includes(h) || extraHosts.map((x) => x.toLowerCase()).includes(h)) return true;
  return KEYLESS_PUBLIC_HOST_SUFFIXES.some((suffix) => h.endsWith(suffix));
}

/** The values of sensitive environment variables, longest first. */
export function collectSecretValues(env: Record<string, string | undefined> = process.env): string[] {
  const values = new Set<string>();
  for (const [name, raw] of Object.entries(env)) {
    if (!raw || !SENSITIVE_ENV_NAME.test(name)) continue;
    const value = raw.trim();
    const minLength = ALWAYS_SECRET_NAMES.has(name.toUpperCase()) ? 4 : MIN_SECRET_LENGTH;
    if (value.length < minLength) continue;
    values.add(value);
    // A URL-valued secret (a database or RPC URL) may appear with its
    // password or key alone, so its parts are redacted too.
    try {
      const url = new URL(value);
      if (url.password && url.password.length >= MIN_SECRET_LENGTH) values.add(decodeURIComponent(url.password));
      if (url.username && url.username.length >= MIN_SECRET_LENGTH) values.add(decodeURIComponent(url.username));
      for (const segment of url.pathname.split("/")) {
        if (segment.length >= 16) values.add(segment);
      }
      for (const [, v] of url.searchParams) {
        if (v.length >= MIN_SECRET_LENGTH) values.add(v);
      }
    } catch {
      // not a URL
    }
  }
  return [...values].sort((a, b) => b.length - a.length);
}

const TOKEN_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/pvf_live_[0-9a-f]{8,}/gi, "pvf_live_[redacted]"],
  [/pvf_user_[0-9a-f]{8,}/gi, "pvf_user_[redacted]"],
  [/whsec_[0-9a-f]{8,}/gi, "whsec_[redacted]"],
  // JSON Web Tokens (session cookies).
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[redacted-jwt]"],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [redacted]"],
  // AES-GCM ciphertext as this platform stores it: hex(iv):hex(tag):hex(data).
  [/\b[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]{2,}\b/gi, "[redacted-ciphertext]"],
  // Private keys (64 hex characters after an explicit label).
  [/(private[_ ]?key["'\s:=]+)(0x)?[0-9a-f]{64}/gi, "$1[redacted]"],
];

function maskUrls(text: string, extraHosts: readonly string[]): string {
  return text.replace(/\b(https?|wss?|postgres(?:ql)?):\/\/[^\s"'<>()`]+/gi, (match) => {
    let url: URL;
    try {
      url = new URL(match);
    } catch {
      return match.replace(/\/\/[^/\s]*@/, "//[redacted]@");
    }
    if (url.protocol.startsWith("postgres")) return `${url.protocol}//[redacted]`;
    if (url.username || url.password) {
      url.username = "";
      url.password = "";
    }
    if (isKeylessPublicHost(url.hostname, extraHosts)) {
      // Keep the URL, but never a credential-looking query parameter.
      for (const key of [...url.searchParams.keys()]) {
        if (/key|token|secret|auth|sig/i.test(key)) url.searchParams.set(key, "[redacted]");
      }
      return url.toString();
    }
    return `${url.protocol}//${url.host}/...`;
  });
}

export interface RedactOptions {
  /** Extra hosts whose URLs may be shown in full (the --base host). */
  keepUrlHosts?: readonly string[];
  /** Values to remove in addition to the environment's (generated test secrets). */
  extraSecrets?: readonly string[];
  /** Environment to read secrets from; defaults to process.env. */
  env?: Record<string, string | undefined>;
}

let cachedEnvSecrets: string[] | null = null;

/** Text with every known secret replaced by a marker. */
export function redactSecrets(text: string, options: RedactOptions = {}): string {
  if (!text) return text;
  const envSecrets = options.env
    ? collectSecretValues(options.env)
    : (cachedEnvSecrets ??= collectSecretValues());
  let out = String(text);
  const all = [...envSecrets, ...(options.extraSecrets ?? []).filter((s) => s && s.length >= MIN_SECRET_LENGTH)];
  for (const secret of all) {
    if (out.includes(secret)) out = out.split(secret).join("[redacted]");
  }
  out = maskUrls(out, options.keepUrlHosts ?? []);
  for (const [pattern, replacement] of TOKEN_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

/** Forget the cached environment secrets (tests change the environment). */
export function resetRedactionCache(): void {
  cachedEnvSecrets = null;
}

/** An error as one line of text, secrets removed. */
export function describeError(err: unknown, options: RedactOptions = {}): string {
  let text: string;
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    text = `${err.name && err.name !== "Error" ? `${err.name}: ` : ""}${err.message}${
      typeof code === "string" && code ? ` [${code}]` : ""
    }`;
  } else {
    text = String(err);
  }
  return redactSecrets(text.replace(/\s+/g, " ").trim(), options).slice(0, 2000);
}
