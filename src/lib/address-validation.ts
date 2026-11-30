/**
 * Strict, zero-dependency, browser- and server-safe address & transaction-id validators
 * across EVM (0x...), Solana (Base58 Ed25519 32-byte pubkeys), and Bitcoin Mainnet
 * (Bech32/Bech32m SegWit/Taproot bc1q.../bc1p... and Base58Check P2PKH/P2SH 1.../3...).
 */

import { sha256 } from "viem";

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

// ---------------------------------------------------------------------------
// Checksums. A payout address is where customers' money goes: a mistyped one
// must be refused, not stored. Base58Check carries a double SHA-256 checksum and
// bech32 / bech32m a BCH checksum; both are verified, not just the shape.
// ---------------------------------------------------------------------------

const BASE58_ENCODE_ALPHABET = BASE58_ALPHABET;

/** Encodes bytes as Base58 (the inverse of decodeBase58). */
export function encodeBase58(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = "";
  while (num > 0n) {
    out = BASE58_ENCODE_ALPHABET[Number(num % 58n)] + out;
    num /= 58n;
  }
  return "1".repeat(zeros) + out;
}

/** The payload of a Base58Check string (version byte included), or null when the checksum fails. */
export function decodeBase58Check(input: string): Uint8Array | null {
  const raw = decodeBase58(input);
  if (!raw || raw.length < 5) return null;
  const payload = raw.slice(0, -4);
  const hash = sha256(sha256(payload, "bytes"), "bytes");
  for (let i = 0; i < 4; i++) {
    if (hash[i] !== raw[raw.length - 4 + i]) return null;
  }
  return payload;
}

/** Base58Check encoding of a payload (version byte included). */
export function encodeBase58Check(payload: Uint8Array): string {
  const hash = sha256(sha256(payload, "bytes"), "bytes");
  const full = new Uint8Array(payload.length + 4);
  full.set(payload);
  full.set(hash.slice(0, 4), payload.length);
  return encodeBase58(full);
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_CONST = 1;
const BECH32M_CONST = 0x2bc830a3;

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) chk ^= GEN[i];
    }
  }
  return chk >>> 0;
}

function convertBits(data: number[], from: number, to: number): number[] | null {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    if (value < 0 || value >> from !== 0) return null;
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  // Witness programs never carry padding bits.
  if (bits >= from || ((acc << (to - bits)) & maxv) !== 0) return null;
  return out;
}

/**
 * Decodes a SegWit address with the given human-readable part ("bc", "ltc"),
 * verifying its checksum: bech32 for version 0, bech32m for version 1 and up
 * (BIP-173, BIP-350). Mixed case is refused, as the BIPs require.
 */
export function decodeSegwitAddress(
  hrp: string,
  addr: string
): { version: number; program: Uint8Array } | null {
  const trimmed = (addr || "").trim();
  if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) return null;
  const lower = trimmed.toLowerCase();
  const sep = lower.lastIndexOf("1");
  if (sep < 1 || sep + 7 > lower.length || lower.length > 90) return null;
  if (lower.slice(0, sep) !== hrp) return null;
  const data: number[] = [];
  for (const ch of lower.slice(sep + 1)) {
    const v = BECH32_CHARSET.indexOf(ch);
    if (v === -1) return null;
    data.push(v);
  }
  const hrpValues = [
    ...Array.from(hrp, (c) => c.charCodeAt(0) >> 5),
    0,
    ...Array.from(hrp, (c) => c.charCodeAt(0) & 31),
  ];
  const version = data[0];
  const check = bech32Polymod([...hrpValues, ...data]);
  if (check !== (version === 0 ? BECH32_CONST : BECH32M_CONST)) return null;
  if (version > 16) return null;
  const program = convertBits(data.slice(1, -6), 5, 8);
  if (!program || program.length < 2 || program.length > 40) return null;
  if (version === 0 && program.length !== 20 && program.length !== 32) return null;
  return { version, program: Uint8Array.from(program) };
}

/** SegWit v0 (P2WPKH, P2WSH) and v1 Taproot only: later versions are not spendable today. */
function isAcceptedSegwit(hrp: string, addr: string): boolean {
  const decoded = decodeSegwitAddress(hrp, addr);
  if (!decoded) return false;
  if (decoded.version === 0) return true;
  return decoded.version === 1 && decoded.program.length === 32;
}

function base58CheckVersion(addr: string): number | null {
  const payload = decodeBase58Check(addr);
  return payload && payload.length === 21 ? payload[0] : null;
}

/**
 * Validates a Bitcoin Mainnet address, checksum included:
 * - Native SegWit v0 (`bc1q...`, P2WPKH or P2WSH, bech32)
 * - Taproot v1 (`bc1p...`, P2TR, bech32m)
 * - Legacy P2PKH (`1...`, version 0x00) and P2SH (`3...`, version 0x05), Base58Check
 */
export function isValidBitcoinAddress(addr: string): boolean {
  if (typeof addr !== "string") return false;
  const trimmed = addr.trim();
  if (!trimmed) return false;
  if (/^bc1/i.test(trimmed)) return isAcceptedSegwit("bc", trimmed);
  if (!/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) return false;
  const version = base58CheckVersion(trimmed);
  return (trimmed[0] === "1" && version === 0x00) || (trimmed[0] === "3" && version === 0x05);
}

/**
 * Validates a Litecoin Mainnet address, checksum included: `ltc1...` SegWit
 * (bech32 / bech32m), `L...` P2PKH (0x30) and `M...` P2SH (0x32). The old
 * `3...` P2SH form is refused: it is also a valid Bitcoin address, and a
 * Bitcoin address pasted into the Litecoin field would lose the payment.
 */
export function isValidLitecoinAddress(addr: string): boolean {
  if (typeof addr !== "string") return false;
  const trimmed = addr.trim();
  if (!trimmed) return false;
  if (/^ltc1/i.test(trimmed)) return isAcceptedSegwit("ltc", trimmed);
  if (!/^[LM][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) return false;
  const version = base58CheckVersion(trimmed);
  return (trimmed[0] === "L" && version === 0x30) || (trimmed[0] === "M" && version === 0x32);
}

/**
 * Validates a Dogecoin Mainnet address, checksum included: `D...` P2PKH (0x1e)
 * and `A...` / `9...` P2SH (0x16). Dogecoin has no SegWit addresses.
 */
export function isValidDogecoinAddress(addr: string): boolean {
  if (typeof addr !== "string") return false;
  const trimmed = addr.trim();
  if (!/^[DA9][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) return false;
  const version = base58CheckVersion(trimmed);
  return (trimmed[0] === "D" && version === 0x1e) || (trimmed[0] !== "D" && version === 0x16);
}

/** Validates a TRON address: Base58Check, 34 characters, version byte 0x41 (`T...`). */
export function isValidTronAddress(addr: string): boolean {
  if (typeof addr !== "string") return false;
  const trimmed = addr.trim();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) return false;
  return base58CheckVersion(trimmed) === 0x41;
}

/** The 20-byte account of a TRON address as lowercase hex without prefix, or null. */
export function tronAddressToHex20(addr: string): string | null {
  if (!isValidTronAddress(addr)) return null;
  const payload = decodeBase58Check(addr.trim());
  if (!payload) return null;
  return Array.from(payload.slice(1), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A TRON address from its hex form: `41` + 20 bytes (as the TRON APIs return
 * it), `0x` + 20 bytes (the EVM-style form), or 20 bytes of bare hex.
 */
export function tronAddressFromHex(hex: string): string | null {
  let clean = String(hex || "").trim().toLowerCase();
  if (clean.startsWith("0x")) clean = clean.slice(2);
  if (/^41[0-9a-f]{40}$/.test(clean)) clean = clean.slice(2);
  if (!/^[0-9a-f]{40}$/.test(clean)) return null;
  const payload = new Uint8Array(21);
  payload[0] = 0x41;
  for (let i = 0; i < 20; i++) payload[i + 1] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return encodeBase58Check(payload);
}

/** A TRON transaction id: 64 hex characters (a leading 0x is tolerated and removed). */
export function normalizeTronTxid(txid: string): string | null {
  let clean = String(txid || "").trim();
  if (/^0x/i.test(clean)) clean = clean.slice(2);
  return /^[0-9a-fA-F]{64}$/.test(clean) ? clean.toLowerCase() : null;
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

  // Bech32 is case-insensitive: one canonical (lowercase) form per address.
  if (/^(bc1|ltc1)/i.test(trimmed)) {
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
  if (scope === "litecoin") {
    return isValidLitecoinAddress(trimmed);
  }
  if (scope === "dogecoin") {
    return isValidDogecoinAddress(trimmed);
  }
  if (scope === "tron") {
    return isValidTronAddress(trimmed);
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
    isValidBitcoinAddress(trimmed) ||
    isValidLitecoinAddress(trimmed) ||
    isValidDogecoinAddress(trimmed) ||
    isValidTronAddress(trimmed)
  );
}
