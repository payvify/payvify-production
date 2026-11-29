/**
 * Whether the Base Sepolia test network is offered.
 *
 * Off unless `NEXT_PUBLIC_ENABLE_TESTNET` is exactly "true". Test invoices can
 * be settled without a real payment, so a missing variable must never turn
 * them on. The variable is inlined at build time for client components, which
 * is why it is read through this literal property access.
 */
export function isTestnetEnabled(): boolean {
  return (process.env.NEXT_PUBLIC_ENABLE_TESTNET ?? "false").toLowerCase() === "true";
}

/**
 * Network preselected in payment forms: the sandbox while developing with the
 * testnet on, a real network otherwise. A form that defaults to a disabled
 * network fails on the first click.
 */
export const DEFAULT_INVOICE_NETWORK: "base_sepolia" | "base" = isTestnetEnabled()
  ? "base_sepolia"
  : "base";
