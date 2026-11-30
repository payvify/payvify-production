import { getAuthenticatedUser, type AuthenticatedContext } from "./auth-server";
import { query, type MerchantRow } from "./db";

/**
 * The signed-in merchant and their stores, for the pages under /dashboard.
 *
 * Store secrets (API key hash and ciphertext, webhook secret ciphertext) are
 * removed here, so a page can pass `stores` to a client component as it is.
 */

export type SafeStore = Omit<
  MerchantRow,
  "api_key_hash" | "api_key_encrypted" | "webhook_secret_encrypted"
>;

export interface MerchantContext {
  auth: AuthenticatedContext;
  stores: SafeStore[];
  storeIds: string[];
}

export function toSafeStore(store: MerchantRow): SafeStore {
  const {
    api_key_hash: _hash,
    api_key_encrypted: _key,
    webhook_secret_encrypted: _secret,
    ...rest
  } = store;
  return rest;
}

/** Null when nobody is signed in (the page should redirect to /login). */
export async function getMerchantContext(): Promise<MerchantContext | null> {
  const auth = await getAuthenticatedUser();
  if (!auth) return null;
  const rows = await query<MerchantRow>(
    "SELECT * FROM merchants WHERE user_id = $1 ORDER BY created_at ASC",
    [auth.user.id]
  );
  const stores = rows.map(toSafeStore);
  return { auth, stores, storeIds: stores.map((s) => s.id) };
}

/**
 * "$1,$2,..." for an IN (...) list of store ids, starting after `offset`
 * parameters that come before it in the query.
 */
export function storeIdPlaceholders(ids: readonly string[], offset = 0): string {
  return ids.map((_, i) => `$${offset + i + 1}`).join(",");
}

/**
 * The store ids a request may read: one owned store when `requested` names
 * it, otherwise all of them. Never returns a store the merchant does not own.
 */
export function resolveStoreScope(
  storeIds: readonly string[],
  requested: string | null | undefined
): string[] {
  const wanted = (requested || "").trim();
  if (wanted && storeIds.includes(wanted)) return [wanted];
  return [...storeIds];
}
