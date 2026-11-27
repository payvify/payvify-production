/**
 * Strict, zero-dependency, browser- and server-safe address & transaction-id validators
 * across EVM (0x...), Solana (Base58 Ed25519 32-byte pubkeys), and Bitcoin Mainnet
 * (Bech32/Bech32m SegWit/Taproot bc1q.../bc1p... and Base58Check P2PKH/P2SH 1.../3...).
 */

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map<string, number>();
for (let i = 0; i < BASE58_ALPHABET.length; i++) {
  BASE58_MAP.set(BASE58_ALPHABET[i], i);
}

/**
 * Decodes a Base58 string into raw bytes without external dependencies.
 * Returns `null` if any character falls outside the Bitcoin/Solana Base58 alphabet.
 */
export function decodeBase58(input: string): Uint8Array | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let leadingZeros = 0;
  while (leadingZeros < trimmed.length && trimmed[leadingZeros] === "1") {
    leadingZeros++;
  }

  let num = 0n;
  for (let i = leadingZeros; i < trimmed.length; i++) {
    const val = BASE58_MAP.get(trimmed[i]);
    if (val === undefined) return null;
    num = num * 58n + BigInt(val);
  }

  const byteList: number[] = [];
  while (num > 0n) {
    byteList.push(Number(num & 0xffn));
    num >>= 8n;
  }
  byteList.reverse();

  const out = new Uint8Array(leadingZeros + byteList.length);
  for (let i = 0; i < byteList.length; i++) {
    out[leadingZeros + i] = byteList[i];
  }
  return out;
}

/**
 * Validates a 42-character hexadecimal EVM wallet or contract address (`0x...`).
 */
export function isValidEvmAddressFormat(addr: string): boolean {
  if (typeof addr !== "string") return false;
  return /^0x[a-fA-F0-9]{40}$/.test(addr.trim());
}

/**
 * Validates a Solana Mainnet Ed25519 public key:
 * - Strict Base58 alphabet (`[1-9A-HJ-NP-Za-km-z]{32,44}`)
 * - Exact decoded byte length === 32 bytes
 */
export function isValidSolanaAddress(addr: string): boolean {
  if (typeof addr !== "string") return false;
  const trimmed = addr.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
    return false;
  }
  const decoded = decodeBase58(trimmed);
  return decoded !== null && decoded.length === 32;
}

/**
 * Validates a Solana Base58 Ed25519 transaction signature (64 decoded bytes).
 */
export function isValidSolanaSignature(sig: string): boolean {
  if (typeof sig !== "string") return false;
  const trimmed = sig.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(trimmed)) {
    return false;
  }
  const decoded = decodeBase58(trimmed);
  return decoded !== null && decoded.length === 64;
}

/**
 * Validates a Bitcoin Mainnet address:
 * - Native SegWit v0 Bech32 (`bc1q...`, 42 chars P2WPKH or 62 chars P2WSH, single-case)
 * - Taproot SegWit v1 Bech32m (`bc1p...`, 62 chars P2TR, single-case)
 * - Legacy P2PKH (`1...`) and P2SH (`3...`) Base58Check (25 decoded bytes with version 0x00 or 0x05)
 */
export function isValidBitcoinAddress(addr: string): boolean {
  if (typeof addr !== "string") return false;
  const trimmed = addr.trim();
  if (!trimmed) return false;

  // Bech32 / Bech32m Mainnet (BIP-173 / BIP-350 forbids mixed case)
  if (/^bc1/i.test(trimmed)) {
    if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) {
      return false;
    }
    const lower = trimmed.toLowerCase();
    // SegWit v0: P2WPKH (42 chars) or P2WSH (62 chars)
    if (
      /^bc1q[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(lower) ||
      /^bc1q[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/.test(lower)
    ) {
      return true;
    }
    // Taproot v1: P2TR (62 chars)
    if (/^bc1p[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/.test(lower)) {
      return true;
    }
    return false;
  }

  // Legacy P2PKH (1...) or P2SH (3...) Mainnet Base58Check
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
    const decoded = decodeBase58(trimmed);
    if (!decoded || decoded.length !== 25) {
      return false;
    }
    const versionByte = decoded[0];
    if (trimmed.startsWith("1") && versionByte !== 0x00) return false;
    if (trimmed.startsWith("3") && versionByte !== 0x05) return false;
    return true;
  }

  return false;
}

/**
 * Validates a 64-character hexadecimal Bitcoin TXID.
 */
export function isValidBitcoinTxid(txid: string): boolean {
  if (typeof txid !== "string") return false;
  return /^[0-9a-fA-F]{64}$/.test(txid.trim());
}

/**
 * Normalizes an address for deterministic AML watchlist storage and comparison:
 * - Lowercases EVM (`0x...`) and Bitcoin Bech32 (`bc1...`) addresses.
 * - PRESERVES EXACT CASE for Base58 Solana addresses and Base58 Bitcoin (`1...` / `3...`) addresses.
 */
export function normalizeAddressForAml(
  addr: string,
  chainScope?: string
): string {
  const trimmed = (addr || "").trim();
  if (!trimmed) return "";

  const scope = (chainScope || "").trim().toLowerCase();
  if (scope === "solana") {
    return trimmed;
  }

  if (/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  if (/^bc1/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  // Base58 Solana or Base58Check Bitcoin (1... / 3...) — exact case MUST be preserved
  return trimmed;
}

/**
 * Checks whether an address is valid for a specific chain scope (or any supported chain when scope === 'all').
 */
export function isValidAddressForScope(
  addr: string,
  chainScope = "all"
): boolean {
  const trimmed = (addr || "").trim();
  const scope = chainScope.trim().toLowerCase();

  if (scope === "solana") {
    return isValidSolanaAddress(trimmed);
  }
  if (scope === "bitcoin") {
    return isValidBitcoinAddress(trimmed);
  }
  if (
    scope === "base" ||
    scope === "polygon" ||
    scope === "arbitrum" ||
    scope === "bsc" ||
    scope === "base_sepolia" ||
    scope === "evm"
  ) {
    return isValidEvmAddressFormat(trimmed);
  }

  // 'all' — accept valid EVM, Solana, or Bitcoin Mainnet address
  return (
    isValidEvmAddressFormat(trimmed) ||
    isValidSolanaAddress(trimmed) ||
    isValidBitcoinAddress(trimmed)
  );
}
