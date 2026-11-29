/**
 * Corrections to stored articles and guides.
 *
 * The articles were written with claims the product does not support: that the
 * router contract was audited, that sanctions screening takes under a
 * millisecond, that verification has 99.99% uptime. The pages built from code
 * were corrected by editing them; the articles live in the database, so the same
 * corrections are expressed here as text rules and applied once to stored rows
 * (see `applyStoredContentCorrections` in db.ts), keeping the original text in
 * a backup table.
 *
 * Rules are narrow on purpose. Each one targets a phrase that makes a claim about
 * Payvify itself and leaves alone the same word used accurately elsewhere
 * ("audited OpenZeppelin libraries", "security auditors", an audited wallet).
 * Applying the rules twice gives the same text as applying them once. No rule
 * introduces a quote, backslash or line break, so text inside JSON columns stays
 * valid JSON.
 */

export const CONTENT_CORRECTIONS_MARKER_KEY = "content_corrections_v1";

interface CorrectionRule {
  pattern: RegExp;
  replacement: string;
}

/** Builds a pattern from literal text, tolerating any whitespace where the text has a space. */
function phrase(text: string): RegExp {
  const escaped = text
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/ /g, "\\s+");
  return new RegExp(escaped, "g");
}

const RULES: ReadonlyArray<CorrectionRule> = [
  // --- The router contract has not been audited -------------------------------
  { pattern: phrase("inside an audited Solidity router"), replacement: "inside a Solidity router" },
  { pattern: phrase("an unstoppable, audited Solidity router"), replacement: "a non-upgradeable Solidity router" },
  { pattern: phrase("to Audited Router Infrastructure"), replacement: "to Maintained Router Infrastructure" },
  { pattern: phrase("Audited pass-through smart contracts ("), replacement: "Pass-through smart contracts (" },
  { pattern: phrase("it is live, audited production software"), replacement: "it is live production software" },
  { pattern: phrase("whenever an audited PayvifyRouter smart contract"), replacement: "whenever a PayvifyRouter smart contract" },
  { pattern: phrase(", an audited pass-through atomic splitter"), replacement: ", a pass-through atomic splitter" },
  { pattern: phrase("Writing audited smart contracts and"), replacement: "Writing careful smart contracts and" },

  // --- Screening latency was never measured -----------------------------------
  { pattern: phrase("Sub-millisecond (`<1ms`) automated screening"), replacement: "Automated screening" },
  {
    pattern: phrase("in under 1 millisecond (<1ms)—adding zero external API latency"),
    replacement: "with one indexed lookup—adding no third-party API call",
  },
  { pattern: phrase("passes through sub-millisecond OFAC"), replacement: "passes through automated OFAC" },
  {
    pattern: phrase("with sub-millisecond latency and zero external API dependency"),
    replacement: "with zero external API dependency",
  },
  { pattern: phrase("in local SQLite in <1ms BEFORE"), replacement: "in the database BEFORE" },
  { pattern: phrase("Registration proceeds in `<1ms`."), replacement: "Registration proceeds." },
  { pattern: phrase("replays in `<1ms` before"), replacement: "replays before" },
  { pattern: phrase("addresses in `<1ms` against"), replacement: "addresses against" },
  { pattern: phrase("**Real-time `<1ms`** `strict`"), replacement: "**Real-time** `strict`" },
  // Every remaining use is an adjective in front of what it describes.
  { pattern: /`<1ms`\s+/g, replacement: "" },
  { pattern: /<1ms\s+/g, replacement: "" },

  // --- Uptime was never measured ---------------------------------------------
  {
    pattern: phrase("delivers 99.99% verification uptime without leaking infrastructure secrets"),
    replacement: "keeps verification available through a provider outage without leaking infrastructure secrets",
  },
  {
    pattern: phrase("enough for 99.99% payment uptime?"),
    replacement: "enough to keep payment verification available?",
  },
  {
    pattern: phrase("**`99.99%` composite multi-provider availability**"),
    replacement: "**Higher composite availability across independent providers**",
  },
  {
    pattern: phrase("Achieving 99.99% Verification Uptime Across EVM Chains"),
    replacement: "Keeping Verification Available Across EVM Chains",
  },
  {
    pattern: phrase("payment verification achieves **99.99% composite availability** even if"),
    replacement: "payment verification stays available even if",
  },

  // --- Absolutes about custody ------------------------------------------------
  {
    pattern: phrase("is non-upgradeable and holds zero token balances between blocks, removing"),
    replacement: "is non-upgradeable and never takes custody of a payment, removing",
  },
  {
    pattern: phrase("**Technically impossible** — tokens sit in merchant's own wallet"),
    replacement: "**Not possible for settled funds** — tokens sit in merchant's own wallet",
  },

  // --- Links to asset pages that no longer exist (EURC and ETH are not accepted)
  // The link text excludes "[" so a match can never start at an earlier bracket
  // (the opening bracket of a JSON array, for one).
  { pattern: /\[([^[\]\n]+)\]\(\/accept\/(?:eurc|eth)\)/g, replacement: "$1" },
  // The same pages named in running text and in a guide's related links.
  {
    pattern: phrase(
      "If you also accept ETH via /accept/eth, sweeping ETH into USDC on the same day locks your USD cost basis immediately."
    ),
    replacement:
      "If you also hold ETH, sweeping it into USDC on the same day locks your USD cost basis immediately.",
  },
  {
    pattern: /\{"label":"Accept (?:EURC|ETH) Payments","href":"\/accept\/(?:eurc|eth)"\},/g,
    replacement: "",
  },
];

/** Applies every correction rule to a piece of stored text. */
export function correctContentText(text: string): string {
  if (!text) return text;
  let result = text;
  for (const rule of RULES) {
    result = result.replace(rule.pattern, rule.replacement);
  }
  return result;
}

/** Columns that identify or locate a row, or hold citations; never rewritten. */
const PROTECTED_COLUMNS = new Set([
  "id",
  "slug",
  "canonical_url",
  "sources_json",
]);

export interface ColumnCorrection {
  column: string;
  original: string;
  corrected: string;
}

/**
 * Returns the columns of a row whose text changes under the rules. A `_json`
 * column is skipped when the corrected text would no longer parse.
 */
export function correctContentRow(
  row: Record<string, unknown>
): ColumnCorrection[] {
  const changes: ColumnCorrection[] = [];
  for (const [column, value] of Object.entries(row)) {
    if (typeof value !== "string" || !value) continue;
    if (PROTECTED_COLUMNS.has(column) || column.endsWith("_url") || column.endsWith("_at")) {
      continue;
    }
    const corrected = correctContentText(value);
    if (corrected === value) continue;
    if (column.endsWith("_json")) {
      try {
        JSON.parse(corrected);
      } catch {
        continue;
      }
    }
    changes.push({ column, original: value, corrected });
  }
  return changes;
}
