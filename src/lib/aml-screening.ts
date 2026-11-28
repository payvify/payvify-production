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

const EXTERNAL_AML_TIMEOUT_MS = 3000;
const DEFAULT_EXTERNAL_AML_BASE_URL =
  "https://public.chainalysis.com/api/v1/address";

async function checkExternalSanctionsOracle(params: {
  normalizedAddress: string;
  chainScope: string;
  apiKey: string;
}): Promise<AmlScreenedAddressRow | null> {
  const cleanKey = params.apiKey.trim();
  if (!cleanKey) return null;

  const baseEndpoint = (
    process.env.EXTERNAL_AML_API_URL || DEFAULT_EXTERNAL_AML_BASE_URL
  )
    .trim()
    .replace(/\/$/, "");

  try {
    const res = await fetch(
      `${baseEndpoint}/${encodeURIComponent(params.normalizedAddress)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-API-Key": cleanKey,
        },
        signal: AbortSignal.timeout(EXTERNAL_AML_TIMEOUT_MS),
      }
    );

    if (!res.ok) {
      return null;
    }

    const payload = (await res.json()) as {
      identifications?: Array<{
        category?: string;
        name?: string;
        description?: string;
      }>;
      sanctioned?: boolean;
      blocked?: boolean;
      match?: boolean;
      category?: string;
      reason?: string;
    };

    const identifications = Array.isArray(payload.identifications)
      ? payload.identifications
      : [];
    const genericHit =
      payload.sanctioned === true ||
      payload.blocked === true ||
      payload.match === true;

    if (identifications.length === 0 && !genericHit) {
      return null;
    }

    const first = identifications[0];
    const rawCat = String(
      first?.category || payload.category || "sanctions"
    ).toLowerCase();
    const riskCategory: AmlRiskCategory =
      rawCat.includes("exploit") || rawCat.includes("hack")
        ? "exploit"
        : rawCat.includes("scam") || rawCat.includes("fraud")
          ? "scam"
          : "sanctions";

    const reasonText =
      [first?.name, first?.description, payload.reason]
        .filter((v): v is string => Boolean(v && v.trim()))
        .join(" — ")
        .slice(0, 280) ||
      "Flagged by external sanctions screening oracle";

    return {
      id: "ext_aml_match",
      address: params.normalizedAddress,
      chain_scope: params.chainScope || "all",
      risk_category: riskCategory,
      source: "external_aml_oracle",
      reason: reasonText,
      is_active: 1,
      created_at: new Date().toISOString(),
    };
  } catch {
    // Fail open to local PostgreSQL screening results on external timeout or network error
    return null;
  }
}

/**
 * Checks an EVM (`0x...`), Solana (Base58), or Bitcoin (`bc1...` / `1...` / `3...`) wallet address
 * against active PostgreSQL AML/sanctions/exploit entries, followed by an optional 3000 ms
 * external sanctions oracle check when `externalAmlApiKey` is configured in the Admin Vault.
 * Preserves exact case for Base58 addresses while lowercasing hex EVM and Bech32 Bitcoin addresses.
 */
export async function checkAddressAmlRisk(
  address: string,
  optionsOrScope?: string | AmlCheckOptions
): Promise<AmlCheckResult> {
  const cfg = await getRuntimeConfig();
  const enforcementMode = cfg.amlEnforcementMode;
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

  let matchedRow = await queryOne<AmlScreenedAddressRow>(
    `SELECT * FROM aml_screened_addresses
     WHERE address = $1
       AND is_active = 1
       AND (LOWER(chain_scope) = 'all' OR LOWER(chain_scope) = $2)
     LIMIT 1`,
    [normalized, scope]
  );

  if (!matchedRow && cfg.externalAmlApiKey) {
    matchedRow = await checkExternalSanctionsOracle({
      normalizedAddress: normalized,
      chainScope: scope,
      apiKey: cfg.externalAmlApiKey,
    });
  }

  if (!matchedRow) {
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
        matchedRow.risk_category,
        new Date().toISOString(),
      ]
    );
  }

  return {
    matched: true,
    blocked,
    flagged,
    enforcementMode,
    match: matchedRow,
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
