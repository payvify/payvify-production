/**
 * Test data for the database suite: payout addresses generated at random (no
 * real person's address is used), and the user and store rows written to the
 * temporary tables, built column by column instead of copied from a real
 * account (a copied row would inherit someone's email, hash and 2FA).
 */
import { randomBytes } from "node:crypto";
import { getAddress } from "viem";
import { encodeBase58, encodeBase58Check } from "../../../src/lib/address-validation";

export interface TestAddresses {
  evm: string;
  solana: string;
  bitcoin: string;
  litecoin: string;
  dogecoin: string;
  tron: string;
}

function versioned(version: number): string {
  const payload = new Uint8Array(21);
  payload[0] = version;
  payload.set(randomBytes(20), 1);
  return encodeBase58Check(payload);
}

/** Fresh addresses for every network, in the formats the validators accept. */
export function generateTestAddresses(): TestAddresses {
  // Solana: 32 random bytes; a leading zero byte would shorten the text, so avoid it.
  const sol = randomBytes(32);
  if (sol[0] === 0) sol[0] = 1;
  return {
    evm: getAddress(`0x${randomBytes(20).toString("hex")}`),
    solana: encodeBase58(sol),
    bitcoin: versioned(0x00), // P2PKH, "1..."
    litecoin: versioned(0x30), // P2PKH, "L..."
    dogecoin: versioned(0x1e), // P2PKH, "D..."
    tron: versioned(0x41), // "T..."
  };
}

export function payoutAddressFor(addresses: TestAddresses, network: string): string {
  switch (network) {
    case "solana":
      return addresses.solana;
    case "bitcoin":
      return addresses.bitcoin;
    case "litecoin":
      return addresses.litecoin;
    case "dogecoin":
      return addresses.dogecoin;
    case "tron":
      return addresses.tron;
    default:
      return addresses.evm;
  }
}

export interface TestAccount {
  tag: string;
  userId: string;
  storeId: string;
  username: string;
  apiKey: string;
  webhookSecret: string;
  addresses: TestAddresses;
}

/** Ids that identify this run's rows (checked after the rollback). */
export function newTestAccount(addresses = generateTestAddresses()): TestAccount {
  const tag = randomBytes(6).toString("hex");
  return {
    tag,
    userId: `usr_verify_${tag}`,
    storeId: `mrc_verify_${tag}`,
    username: `verify_${tag}`,
    apiKey: `pvf_live_${randomBytes(24).toString("hex")}`,
    webhookSecret: `whsec_${randomBytes(24).toString("hex")}`,
    addresses,
  };
}

/** Column values for the test user. Everything not listed takes the column default. */
export function testUserRow(account: TestAccount, helpers: { sha256Hex: (v: string) => string; encrypt: (v: string) => string }, now: string): Record<string, unknown> {
  const personalKey = `pvf_user_${randomBytes(32).toString("hex")}`;
  return {
    id: account.userId,
    username: account.username,
    // Not a bcrypt hash: nobody can sign in as this user.
    password_hash: `verify-no-login-${randomBytes(8).toString("hex")}`,
    email_encrypted: null,
    personal_key_hash: helpers.sha256Hex(personalKey),
    personal_key_encrypted: helpers.encrypt(personalKey),
    default_payout_wallet: account.addresses.evm,
    role: "merchant",
    status: "active",
    is_verified: 0,
    two_fa_enabled: 0,
    telegram_chat_id: null,
    referral_code: null,
    referred_by_user_id: null,
    created_at: now,
    updated_at: now,
  };
}

/** Column values for the test store: a payout address on every network and the local webhook receiver. */
export function testStoreRow(
  account: TestAccount,
  helpers: { sha256Hex: (v: string) => string; encrypt: (v: string) => string },
  callbackUrl: string,
  now: string
): Record<string, unknown> {
  const a = account.addresses;
  return {
    id: account.storeId,
    user_id: account.userId,
    name: `Verify store ${account.tag}`,
    website_url: null,
    api_key_prefix: `${account.apiKey.slice(0, 14)}...`,
    api_key_hash: helpers.sha256Hex(account.apiKey),
    api_key_encrypted: helpers.encrypt(account.apiKey),
    webhook_secret_encrypted: helpers.encrypt(account.webhookSecret),
    callback_url: callbackUrl,
    default_settlement_mode: "auto",
    allow_direct_settlement: 0,
    wallet_base: a.evm,
    wallet_polygon: a.evm,
    wallet_arbitrum: a.evm,
    wallet_bsc: a.evm,
    wallet_base_sepolia: a.evm,
    solana_payout_address: a.solana,
    bitcoin_payout_address: a.bitcoin,
    litecoin_payout_address: a.litecoin,
    dogecoin_payout_address: a.dogecoin,
    tron_payout_address: a.tron,
    created_at: now,
    updated_at: now,
  };
}

/** An INSERT of exactly the given columns, with numbered parameters. */
export function insertStatement(table: string, row: Record<string, unknown>): { text: string; values: unknown[] } {
  if (!/^[a-z_][a-z0-9_]*$/.test(table)) throw new Error(`bad table name ${table}`);
  const cols = Object.keys(row);
  for (const c of cols) if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`bad column name ${c}`);
  return {
    text: `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    values: cols.map((c) => row[c]),
  };
}

/** A random 32-byte transaction hash in a network's format. */
export function randomTxHash(network: string): string {
  if (network === "solana") return encodeBase58(randomBytes(64));
  if (network === "bitcoin" || network === "litecoin" || network === "dogecoin" || network === "tron") return randomBytes(32).toString("hex");
  return `0x${randomBytes(32).toString("hex")}`;
}
