import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/**
 * Outbound HTTP to a URL chosen by a merchant (webhook callbacks).
 *
 * A merchant controls the destination, and the response is shown back to them
 * in the delivery log. Without limits that is a way to make this server read
 * internal addresses on the merchant's behalf (cloud metadata, private
 * services). The rules here:
 *
 * - only http and https, no credentials embedded in the URL;
 * - the host must resolve to public addresses only;
 * - the connection goes to the address that was checked, so a DNS answer that
 *   changes between the check and the connection cannot redirect it;
 * - redirects are not followed.
 */

// Two separate lists on purpose. `net.BlockList` also tests an IPv4 address
// against IPv6 rules by treating it as IPv4-mapped, so an IPv6 rule covering
// `::ffff:0:0/96` in a shared list would block every IPv4 address there is.
const BLOCKED_IPV4 = new net.BlockList();
const BLOCKED_IPV6 = new net.BlockList();

for (const [prefix, bits] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
] as const) {
  BLOCKED_IPV4.addSubnet(prefix, bits, "ipv4");
}

for (const [prefix, bits] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  BLOCKED_IPV6.addSubnet(prefix, bits, "ipv6");
}

/**
 * Canonical text form of an IPv6 address, e.g. `::ffff:127.0.0.1` becomes
 * `::ffff:7f00:1`, so prefixes can be compared whatever notation was used.
 */
function canonicalIpv6(ip: string): string | null {
  try {
    return new URL(`http://[${ip}]/`).hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }
}

/** True for an IP literal that is routable on the public internet. */
export function isPublicIpAddress(ip: string): boolean {
  const clean = (ip || "").trim();
  const family = net.isIP(clean);
  if (family === 4) {
    return !BLOCKED_IPV4.check(clean, "ipv4");
  }
  if (family === 6) {
    const canonical = canonicalIpv6(clean);
    if (!canonical) return false;
    // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::/96) addresses carry an
    // IPv4 destination inside an IPv6 literal. No public service needs to be
    // addressed that way, so they are refused outright rather than unwrapped.
    if (canonical.startsWith("::ffff:") || canonical.startsWith("64:ff9b::")) {
      return false;
    }
    return !BLOCKED_IPV6.check(canonical, "ipv6");
  }
  return false;
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

const INTERNAL_HOSTNAME_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home.arpa",
];

/**
 * Checks a callback URL without touching the network. Returns a sentence
 * describing the problem, or null when the URL is acceptable so far (the host
 * is still resolved and checked again at delivery time).
 */
export function describeUnsafeCallbackUrl(
  rawUrl: string,
  options?: { allowPrivateHosts?: boolean }
): string | null {
  let url: URL;
  try {
    url = new URL((rawUrl || "").trim());
  } catch {
    return "The callback URL is not a valid URL.";
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "The callback URL must use http or https.";
  }
  if (url.username || url.password) {
    return "The callback URL must not contain a username or password.";
  }

  if (options?.allowPrivateHosts) {
    return null;
  }

  const host = stripIpv6Brackets(url.hostname).toLowerCase();
  if (!host) {
    return "The callback URL has no host.";
  }
  if (net.isIP(host)) {
    return isPublicIpAddress(host)
      ? null
      : "The callback URL points to a private or reserved address.";
  }
  if (
    host === "localhost" ||
    !host.includes(".") ||
    INTERNAL_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return "The callback URL must be a public internet host name.";
  }
  return null;
}

/** Private hosts are reachable only outside production (local development). */
export function allowPrivateCallbackHosts(): boolean {
  return process.env.NODE_ENV !== "production";
}

export class UnsafeOutboundUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeOutboundUrlError";
  }
}

async function resolveCheckedAddress(
  hostname: string,
  allowPrivateHosts: boolean
): Promise<{ address: string; family: 4 | 6 }> {
  const host = stripIpv6Brackets(hostname);
  const literalFamily = net.isIP(host);
  if (literalFamily) {
    if (!allowPrivateHosts && !isPublicIpAddress(host)) {
      throw new UnsafeOutboundUrlError(
        "The callback URL points to a private or reserved address."
      );
    }
    return { address: host, family: literalFamily as 4 | 6 };
  }

  const answers = await dns.lookup(host, { all: true, verbatim: true });
  if (answers.length === 0) {
    throw new Error(`Could not resolve ${host}`);
  }
  // Every answer must be public: a name that also resolves to an internal
  // address is rejected rather than trusting whichever one comes first.
  if (
    !allowPrivateHosts &&
    answers.some((answer) => !isPublicIpAddress(answer.address))
  ) {
    throw new UnsafeOutboundUrlError(
      "The callback host resolves to a private or reserved address."
    );
  }
  return {
    address: answers[0].address,
    family: answers[0].family === 6 ? 6 : 4,
  };
}

/**
 * POSTs a body to a merchant-supplied URL under the rules above and returns the
 * status and the first `maxResponseBytes` of the response. A redirect is
 * returned as its 3xx status; it is never followed.
 */
export async function postToCallbackUrl(params: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  maxResponseBytes: number;
}): Promise<{ status: number; body: string }> {
  const allowPrivateHosts = allowPrivateCallbackHosts();
  const problem = describeUnsafeCallbackUrl(params.url, { allowPrivateHosts });
  if (problem) {
    throw new UnsafeOutboundUrlError(problem);
  }

  const url = new URL(params.url.trim());
  const checked = await resolveCheckedAddress(url.hostname, allowPrivateHosts);
  const transport = url.protocol === "https:" ? https : http;

  return await new Promise<{ status: number; body: string }>(
    (resolve, reject) => {
      const req = transport.request(
        {
          protocol: url.protocol,
          hostname: stripIpv6Brackets(url.hostname),
          port: url.port || (url.protocol === "https:" ? 443 : 80),
          path: `${url.pathname}${url.search}`,
          method: "POST",
          headers: {
            ...params.headers,
            "Content-Length": Buffer.byteLength(params.body, "utf8").toString(),
          },
          timeout: params.timeoutMs,
          // Connect to the address that was checked, whatever DNS says now.
          lookup: (_hostname, options, callback) => {
            if (typeof options === "object" && options !== null && options.all) {
              (
                callback as unknown as (
                  err: NodeJS.ErrnoException | null,
                  addresses: Array<{ address: string; family: number }>
                ) => void
              )(null, [{ address: checked.address, family: checked.family }]);
              return;
            }
            (
              callback as unknown as (
                err: NodeJS.ErrnoException | null,
                address: string,
                family: number
              ) => void
            )(null, checked.address, checked.family);
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          let received = 0;
          res.on("data", (chunk: Buffer) => {
            if (received < params.maxResponseBytes) {
              chunks.push(chunk);
            }
            received += chunk.length;
            if (received >= params.maxResponseBytes) {
              res.destroy();
            }
          });
          const finish = () =>
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks)
                .toString("utf8")
                .slice(0, params.maxResponseBytes),
            });
          res.on("end", finish);
          res.on("close", finish);
          res.on("error", finish);
        }
      );

      // Overall deadline: the socket timeout alone resets on every byte.
      const deadline = setTimeout(() => {
        req.destroy(new Error(`Timed out after ${params.timeoutMs} ms`));
      }, params.timeoutMs);

      req.on("timeout", () => {
        req.destroy(new Error(`Timed out after ${params.timeoutMs} ms`));
      });
      req.on("error", (err) => {
        clearTimeout(deadline);
        reject(err);
      });
      req.on("close", () => clearTimeout(deadline));
      req.end(params.body);
    }
  );
}
