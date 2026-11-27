import {
  execute,
  query,
  queryOne,
  setSystemSetting,
  type AmlScreenedAddressRow,
  type AmlScreeningEventRow,
} from "./db";
import {
  getRuntimeConfig,
  invalidateRuntimeConfigCache,
} from "./runtime-config";
import { generateId } from "./security";
import {
  isValidAddressForScope,
  normalizeAddressForAml,
} from "./address-validation";

export type AmlEnforcementMode = "strict" | "flag_only" | "disabled";

export type AmlRiskCategory =
  | "sanctions"
  | "exploit"
  | "scam"
  | "custom_block";

export type AmlScreeningContext =
  | "merchant_wallet_save"
  | "invoice_verify_payer"
  | "checkout_check";

export interface AmlCheckResult {
  matched: boolean;
  blocked: boolean;
  flagged: boolean;
  enforcementMode: AmlEnforcementMode;
  match: AmlScreenedAddressRow | null;
}

export interface AmlCheckOptions {
  chainScope?: string;
  logContext?: AmlScreeningContext;
  invoiceId?: string | null;
}

export async function getAmlEnforcementMode(): Promise<AmlEnforcementMode> {
  const cfg = await getRuntimeConfig();
  return cfg.amlEnforcementMode;
}

export async function setAmlEnforcementMode(
  mode: AmlEnforcementMode
): Promise<void> {
  await setSystemSetting("aml_enforcement_mode", mode);
  invalidateRuntimeConfigCache();
}

/**
 * Checks an EVM (`0x...`), Solana (Base58), or Bitcoin (`bc1...` / `1...` / `3...`) wallet address
 * against active PostgreSQL AML/sanctions/exploit entries.
 * Preserves exact case for Base58 addresses while lowercasing hex EVM and Bech32 Bitcoin addresses.
 */
export async function checkAddressAmlRisk(
  address: string,
  optionsOrScope?: string | AmlCheckOptions
): Promise<AmlCheckResult> {
  const enforcementMode = await getAmlEnforcementMode();
  const options: AmlCheckOptions =
    typeof optionsOrScope === "string"
      ? { chainScope: optionsOrScope }
      : optionsOrScope || {};

  const scope = (options.chainScope || "all").trim().toLowerCase();
  const normalized = normalizeAddressForAml(address || "", scope);

  if (
    enforcementMode === "disabled" ||
    !normalized ||
    !isValidAddressForScope(normalized, scope)
  ) {
    return {
      matched: false,
      blocked: false,
      flagged: false,
      enforcementMode,
      match: null,
    };
  }

  const row = await queryOne<AmlScreenedAddressRow>(
    `SELECT * FROM aml_screened_addresses
     WHERE address = $1
       AND is_active = 1
       AND (LOWER(chain_scope) = 'all' OR LOWER(chain_scope) = $2)
     LIMIT 1`,
    [normalized, scope]
  );

  if (!row) {
    return {
      matched: false,
      blocked: false,
      flagged: false,
      enforcementMode,
      match: null,
    };
  }

  const blocked = enforcementMode === "strict";
  const flagged = enforcementMode === "flag_only";

  if (options.logContext) {
    await execute(
      `INSERT INTO aml_screening_events (
        id, address, context, invoice_id, action_taken, risk_category, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        generateId("amle"),
        normalized,
        options.logContext,
        options.invoiceId ?? null,
        blocked ? "blocked" : "flagged",
        row.risk_category,
        new Date().toISOString(),
      ]
    );
  }

  return {
    matched: true,
    blocked,
    flagged,
    enforcementMode,
    match: row,
  };
}

/**
 * Appends `aml_flagged` compliance metadata cleanly onto an invoice's JSON metadata
 * when `aml_enforcement_mode === 'flag_only'`.
 */
export function appendAmlFlagToInvoiceMetadata(
  existingMetadataJson: string | null,
  riskCategory: string,
  payerAddress: string
): string {
  let baseObj: Record<string, unknown> = {};
  if (existingMetadataJson) {
    try {
      const parsed = JSON.parse(existingMetadataJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        baseObj = parsed as Record<string, unknown>;
      }
    } catch {
      baseObj = { raw_metadata: existingMetadataJson };
    }
  }

  return JSON.stringify({
    ...baseObj,
    aml_flagged: true,
    aml_risk_category: riskCategory,
    aml_flagged_address: normalizeAddressForAml(payerAddress),
    aml_screened_at: new Date().toISOString(),
  });
}

export async function listAmlScreenedAddresses(): Promise<
  AmlScreenedAddressRow[]
> {
  return await query<AmlScreenedAddressRow>(
    "SELECT * FROM aml_screened_addresses ORDER BY is_active DESC, created_at DESC LIMIT 500"
  );
}

export async function listRecentAmlEvents(
  limit = 100
): Promise<AmlScreeningEventRow[]> {
  return await query<AmlScreeningEventRow>(
    "SELECT * FROM aml_screening_events ORDER BY created_at DESC LIMIT $1",
    [limit]
  );
}
