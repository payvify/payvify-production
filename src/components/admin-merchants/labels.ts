import type { PillTone } from "./ui";

/** Display labels shared by the merchant pages. */

export const PAYMENT_METHOD_STATUS: Record<string, { label: string; tone: PillTone }> = {
  active: { label: "Active", tone: "good" },
  needs_address: { label: "Add a payout address", tone: "warn" },
  paused: { label: "Paused by the platform", tone: "bad" },
  coin_paused: { label: "Coin paused by the platform", tone: "bad" },
  fee_balance_due: { label: "Paused until the fee balance is paid", tone: "bad" },
};

export function paymentMethodStatus(status: string): { label: string; tone: PillTone } {
  return PAYMENT_METHOD_STATUS[status] ?? { label: status.replace(/_/g, " "), tone: "muted" };
}

export const PAYMENT_METHOD_FEE: Record<string, string> = {
  on_chain: "Taken on-chain",
  fee_balance: "Fee balance",
  none: "No fee",
};

export function invoiceStatusTone(status: string): PillTone {
  if (status === "paid") return "good";
  if (status === "expired") return "bad";
  if (status === "confirming") return "info";
  return "warn";
}

export function severityTone(severity: string): PillTone {
  if (severity === "critical") return "bad";
  if (severity === "warning") return "warn";
  return "muted";
}

export const SETTLEMENT_MODE_LABELS: Record<string, string> = {
  auto: "Automatic (router where possible)",
  router_split: "Router split only",
  direct_p2p: "Direct transfers",
};

export const AML_CONTEXT_LABELS: Record<string, string> = {
  merchant_wallet_save: "Payout wallet saved",
  invoice_verify_payer: "Payer screened at verification",
  checkout_check: "Checkout check",
};

export const TELEGRAM_PREF_LABELS: Record<string, string> = {
  payment_confirmed: "Payment confirmed",
  payment_detected: "Payment detected",
  invoice_created: "Invoice created",
  invoice_expired: "Invoice expired",
  webhook_failures: "Webhook failures",
  security: "Security alerts",
};

export const CONTACT_CATEGORY_LABELS: Record<string, string> = {
  technical_support: "Technical support",
  merchant_integration: "Merchant integration",
  security_vulnerability: "Security report",
  privacy_gdpr: "Privacy (GDPR)",
  business_partnership: "Business partnership",
};
