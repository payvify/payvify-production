/**
 * The visitor's real IP address.
 *
 * payvify.io is served through Cloudflare, which connects to Vercel on the
 * visitor's behalf. Vercel overwrites `x-forwarded-for` with the address that
 * connected to it, so behind Cloudflare that header holds a Cloudflare edge
 * address, shared by many unrelated visitors. Cloudflare passes the visitor's
 * address in `cf-connecting-ip`.
 *
 * That header is believed only when the connection really came from Cloudflare.
 * A request sent straight to the Vercel deployment can carry any
 * `cf-connecting-ip` it likes, but then `x-forwarded-for` holds the sender's own
 * address, which is not in Cloudflare's ranges, so the header is ignored.
 */

/** Cloudflare's published ranges (https://www.cloudflare.com/ips/). */
const CLOUDFLARE_IPV4_RANGES = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];

const CLOUDFLARE_IPV6_RANGES = [
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

/** IPv4 dotted quad to a 32-bit number, or null. */
export function parseIpv4(value: string): number | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out = out * 256 + n;
  }
  return out;
}

/** IPv6 text to a 128-bit number, or null. Accepts `::` and an embedded IPv4 tail. */
export function parseIpv6(value: string): bigint | null {
  let text = value.trim().toLowerCase();
  if (!text.includes(":")) return null;
  const zone = text.indexOf("%");
  if (zone >= 0) text = text.slice(0, zone);

  // An embedded IPv4 tail ("::ffff:1.2.3.4") becomes two hextets.
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (v4 === null) return null;
    text =
      text.slice(0, lastColon + 1) +
      ((v4 >>> 16) & 0xffff).toString(16) +
      ":" +
      (v4 & 0xffff).toString(16);
  }

  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (groups.length !== 8) return null;

  let out = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    out = (out << 16n) | BigInt(parseInt(group, 16));
  }
  return out;
}

function inIpv4Range(ip: number, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/");
  const baseNum = parseIpv4(base);
  const bits = Number(bitsText);
  if (baseNum === null) return false;
  const size = 2 ** (32 - bits);
  return Math.floor(ip / size) === Math.floor(baseNum / size);
}

function inIpv6Range(ip: bigint, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/");
  const baseNum = parseIpv6(base);
  const bits = BigInt(Number(bitsText));
  if (baseNum === null) return false;
  const shift = 128n - bits;
  return ip >> shift === baseNum >> shift;
}

/** An IPv4-mapped IPv6 address ("::ffff:1.2.3.4") is treated as the IPv4 it carries. */
function mappedIpv4(ip: bigint): number | null {
  return ip >> 32n === 0xffffn ? Number(ip & 0xffffffffn) : null;
}

export function isValidIp(value: string | null | undefined): boolean {
  const text = (value || "").trim();
  if (!text || text.length > 64) return false;
  return parseIpv4(text) !== null || parseIpv6(text) !== null;
}

export function isCloudflareIp(value: string | null | undefined): boolean {
  const text = (value || "").trim();
  const v4 = parseIpv4(text);
  if (v4 !== null) return CLOUDFLARE_IPV4_RANGES.some((r) => inIpv4Range(v4, r));
  const v6 = parseIpv6(text);
  if (v6 === null) return false;
  const mapped = mappedIpv4(v6);
  if (mapped !== null) return CLOUDFLARE_IPV4_RANGES.some((r) => inIpv4Range(mapped, r));
  return CLOUDFLARE_IPV6_RANGES.some((r) => inIpv6Range(v6, r));
}

/** The address that connected to the platform, as the platform reports it. */
function connectingAddress(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return (headers.get("x-real-ip") || "").trim();
}

/**
 * Whether the request reached the platform through Cloudflare, so that the
 * other headers Cloudflare adds (such as `cf-ipcountry`) can be believed.
 */
export function isViaCloudflare(headers: Headers): boolean {
  return isCloudflareIp(connectingAddress(headers));
}

export function resolveClientIp(headers: Headers): string {
  const connecting = connectingAddress(headers);
  const viaCloudflare = (headers.get("cf-connecting-ip") || "").trim();
  if (viaCloudflare && isCloudflareIp(connecting) && isValidIp(viaCloudflare)) {
    return viaCloudflare.slice(0, 64);
  }
  return (connecting || "127.0.0.1").slice(0, 64);
}
