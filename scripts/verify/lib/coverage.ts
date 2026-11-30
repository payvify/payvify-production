/**
 * The coverage matrix: every mainnet network/coin pair ("rail") a customer can
 * pay with must be known everywhere the platform describes it.
 *
 * Pure: every function takes the data it compares.
 */

export interface RailRef {
  network: string;
  currency: string;
  key: string;
}

export interface NetworkConfigLike {
  isTestnet: boolean;
  name: string;
  shortName: string;
  supportedCurrencies: readonly string[];
  assets: Partial<Record<string, { address: string; decimals: number } | undefined>>;
}

/** Network keys in the chain-constants order with their coins, testnets left out. */
export function expectedMainnetRails(networks: Readonly<Record<string, NetworkConfigLike>>): RailRef[] {
  const out: RailRef[] = [];
  for (const [network, cfg] of Object.entries(networks)) {
    if (cfg.isTestnet || network === "base_sepolia") continue;
    for (const currency of cfg.supportedCurrencies) out.push({ network, currency, key: `${network}:${currency}` });
  }
  return out;
}

export function diffKeys(expected: readonly string[], actual: readonly string[]): { missing: string[]; extra: string[]; duplicates: string[] } {
  const want = new Set(expected);
  const have = new Set(actual);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const k of actual) {
    if (seen.has(k)) duplicates.push(k);
    seen.add(k);
  }
  return {
    missing: expected.filter((k) => !have.has(k)),
    extra: actual.filter((k) => !want.has(k)),
    duplicates,
  };
}

/** Rails whose asset entry (address and decimals) is missing or malformed. */
export function railsWithoutAssets(rails: readonly RailRef[], networks: Readonly<Record<string, NetworkConfigLike>>): string[] {
  return rails
    .filter((r) => {
      const asset = networks[r.network]?.assets[r.currency];
      return !asset || typeof asset.address !== "string" || !asset.address || !Number.isInteger(asset.decimals) || asset.decimals <= 0;
    })
    .map((r) => r.key);
}

export interface AcceptPageLike {
  slug: string;
  symbol: string;
  supportedNetworks: ReadonlyArray<{ network: string; chainSlug?: string }>;
}

export interface NetworkPageLike {
  slug: string;
  internalChainKey: string;
  name: string;
  specs: { supportedTokens: readonly string[] };
}

/** The network key an /accept page row refers to: by its chainSlug, else by name. */
export function networkKeyOfAcceptRow(
  row: { network: string; chainSlug?: string },
  networkPages: Readonly<Record<string, NetworkPageLike>>,
  networks: Readonly<Record<string, NetworkConfigLike>>
): string | null {
  if (row.chainSlug && networkPages[row.chainSlug]) return networkPages[row.chainSlug].internalChainKey;
  const name = row.network.toLowerCase();
  for (const [key, cfg] of Object.entries(networks)) {
    if (cfg.isTestnet) continue;
    if (name === cfg.name.toLowerCase() || name.startsWith(cfg.shortName.toLowerCase())) return key;
  }
  return null;
}

export interface CoinPageReport {
  /** Coins accepted at checkout with no /accept page. */
  coinsWithoutPage: string[];
  /** Per page: networks a coin is accepted on that the page does not list, and listed ones it is not accepted on. */
  pageProblems: Array<{ slug: string; missing: string[]; extra: string[]; unknownRows: string[] }>;
  /** /accept pages for a coin no rail accepts. */
  pagesWithoutRail: string[];
}

export function acceptPageCoverage(
  rails: readonly RailRef[],
  acceptPages: Readonly<Record<string, AcceptPageLike>>,
  networkPages: Readonly<Record<string, NetworkPageLike>>,
  networks: Readonly<Record<string, NetworkConfigLike>>
): CoinPageReport {
  const coins = [...new Set(rails.map((r) => r.currency))];
  const pageBySymbol = new Map(Object.values(acceptPages).map((p) => [p.symbol.toUpperCase(), p]));
  const report: CoinPageReport = { coinsWithoutPage: [], pageProblems: [], pagesWithoutRail: [] };
  for (const coin of coins) {
    if (!pageBySymbol.has(coin)) report.coinsWithoutPage.push(coin);
  }
  for (const page of Object.values(acceptPages)) {
    const symbol = page.symbol.toUpperCase();
    const accepted = rails.filter((r) => r.currency === symbol).map((r) => r.network);
    if (!accepted.length) {
      report.pagesWithoutRail.push(`/accept/${page.slug} (${symbol})`);
      continue;
    }
    const listed: string[] = [];
    const unknownRows: string[] = [];
    for (const row of page.supportedNetworks) {
      const key = networkKeyOfAcceptRow(row, networkPages, networks);
      if (key) listed.push(key);
      else unknownRows.push(row.network);
    }
    const missing = accepted.filter((n) => !listed.includes(n));
    const extra = [...new Set(listed.filter((n) => !accepted.includes(n)))];
    if (missing.length || extra.length || unknownRows.length) report.pageProblems.push({ slug: page.slug, missing, extra, unknownRows });
  }
  return report;
}

export interface NetworkPageReport {
  networksWithoutPage: string[];
  /** Per page: coins accepted on the network that its token list does not name. */
  tokenProblems: Array<{ slug: string; network: string; missing: string[] }>;
}

/** Whether a free-text token label names a coin ("Polygon USDT0" names USDT). */
export function labelNamesCoin(label: string, coin: string): boolean {
  return new RegExp(`(?<![A-Z])${coin}(?![A-Z])`).test(label);
}

export function networkPageCoverage(rails: readonly RailRef[], networkPages: Readonly<Record<string, NetworkPageLike>>): NetworkPageReport {
  const report: NetworkPageReport = { networksWithoutPage: [], tokenProblems: [] };
  const pageByNetwork = new Map(Object.values(networkPages).map((p) => [p.internalChainKey, p]));
  const networksInOrder = [...new Set(rails.map((r) => r.network))];
  for (const network of networksInOrder) {
    const page = pageByNetwork.get(network);
    if (!page) {
      report.networksWithoutPage.push(network);
      continue;
    }
    const coins = rails.filter((r) => r.network === network).map((r) => r.currency);
    const missing = coins.filter((coin) => !page.specs.supportedTokens.some((label) => labelNamesCoin(label, coin)));
    if (missing.length) report.tokenProblems.push({ slug: page.slug, network, missing });
  }
  return report;
}
