/**
 * External suite (npm run verify -- --external): read-only requests to the
 * public chain, RPC and price APIs the platform depends on. No database, no
 * secrets: only the keyless public endpoints are called.
 *
 *  - the public RPC endpoints the checkout hands to wallets answer from a
 *    browser (CORS) with the right chain id, and the token contracts have the
 *    decimals the application assumes (what `npm run check:chains` checks,
 *    extended here);
 *  - every public fallback endpoint the server uses (rpc-manager.ts) answers
 *    with a chain tip, per network (an endpoint that stays silent on a second
 *    attempt fails the check and is named), and the endpoints agree;
 *  - USDT on TRON has 6 decimals (TRON JSON-RPC and TronGrid);
 *  - every market price source answers for every price-quoted coin, and the
 *    sources agree; EUR/USD and the checkout's display rates are available.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CheckRecorder, SkipCheck, lines } from "../lib/recorder";
import { describeError } from "../lib/sanitize";
import { parsePublicFallbackUrls } from "../db/network-guard";
import { judgeFallbackTips, type TipReading } from "../lib/endpoint-checks";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const rec = new CheckRecorder("external");
const TIMEOUT_MS = 12_000;

async function getJson(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; json: unknown; text: string; ms: number; headers: Headers | null }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text, ms: Date.now() - started, headers: res.headers };
  } catch (err) {
    return { ok: false, status: 0, json: null, text: describeError(err), ms: Date.now() - started, headers: null };
  }
}

function rpcBody(method: string, params: unknown[] = []): string {
  return JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
}

async function jsonRpc(url: string, method: string, params: unknown[] = [], headers: Record<string, string> = {}): Promise<{ result: unknown; error: string; ms: number; cors: string }> {
  const r = await getJson(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: rpcBody(method, params) });
  const body = (r.json ?? {}) as { result?: unknown; error?: { message?: string } | string };
  const error = r.status === 0 ? r.text : body.error ? (typeof body.error === "string" ? body.error : body.error.message || "error") : r.ok ? "" : `HTTP ${r.status}`;
  return { result: body.result, error: body.result === undefined && !error ? "no result" : error, ms: r.ms, cors: r.headers?.get("access-control-allow-origin") || "" };
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Spread between the highest and the lowest of positive numbers, as a fraction of the lowest. */
export function spread(values: number[]): number {
  const v = values.filter((x) => Number.isFinite(x) && x > 0);
  if (v.length < 2) return 0;
  return (Math.max(...v) - Math.min(...v)) / Math.min(...v);
}

/** The MARKETS table of price-feed.ts: coin -> source symbols. */
export function parseMarkets(source: string): Record<string, { coinbase: string; kraken: string; coingecko: string; binance: string }> {
  const start = source.indexOf("const MARKETS");
  const end = source.indexOf("};", start);
  const out: Record<string, { coinbase: string; kraken: string; coingecko: string; binance: string }> = {};
  if (start < 0 || end < 0) return out;
  for (const m of source.slice(start, end).matchAll(/([A-Z]+):\s*\{\s*coinbase:\s*"([^"]+)",\s*kraken:\s*"([^"]+)",\s*coingecko:\s*"([^"]+)",\s*binance:\s*"([^"]+)"\s*\}/g)) {
    out[m[1]] = { coinbase: m[2], kraken: m[3], coingecko: m[4], binance: m[5] };
  }
  return out;
}

async function main() {
  const constants = await import("../../../src/lib/chain-constants");
  const { parseTipHeightResponse } = await import("../../../src/lib/rpc-manager");
  const networks = constants.ALL_SUPPORTED_NETWORKS as unknown as Record<
    string,
    { chainId: number; name: string; isTestnet: boolean; family: string; assets: Record<string, { address: string; decimals: number } | undefined> }
  >;
  const fallbacks = parsePublicFallbackUrls(readFileSync(join(ROOT, "src", "lib", "rpc-manager.ts"), "utf8"));

  // ------------------------------------------------------ checkout endpoints
  for (const net of ["base", "polygon", "arbitrum", "bsc"] as const) {
    const urls = [...constants.PUBLIC_WALLET_RPC_LISTS[net]];
    const expected = networks[net].chainId;
    let usable: string | null = null;
    await rec.run(
      {
        id: `external.checkout-rpc.${net}`,
        area: "Checkout RPC endpoints",
        proves: `At least one public ${networks[net].name} endpoint handed to wallets answers eth_chainId ${expected} with CORS for payvify.io, and the first one (offered to wallets) does.`,
      },
      async () => {
        const rows: string[] = [];
        let firstOk = false;
        for (const [i, url] of urls.entries()) {
          const r = await getJson(url, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://payvify.io" }, body: rpcBody("eth_chainId") });
          const allow = r.headers?.get("access-control-allow-origin") || "";
          const cors = allow === "*" || allow === "https://payvify.io";
          const result = (r.json as { result?: string } | null)?.result;
          const chainId = typeof result === "string" ? Number(BigInt(result)) : null;
          const ok = chainId === expected && cors;
          if (ok && !usable) usable = url;
          if (i === 0) firstOk = ok;
          rows.push(`${ok ? "ok " : "-- "} ${host(url)} ${r.ms} ms${ok ? "" : ` (${chainId === null ? r.text.slice(0, 80) || `HTTP ${r.status}` : chainId !== expected ? `chain ${chainId}` : "no CORS header"})`}`);
        }
        return { result: usable && firstOk ? "PASS" : "FAIL", details: lines(`${rows.filter((r) => r.startsWith("ok")).length} of ${urls.length} usable from a browser.`, rows) };
      }
    );
    await rec.run(
      {
        id: `external.tokens.${net}`,
        area: "Token contracts",
        proves: `The USDC, USDT and EURC contracts on ${networks[net].name} report the decimals and a symbol matching chain-constants.ts.`,
      },
      async () => {
        const url = usable || fallbacks[net]?.[0];
        if (!url) throw new SkipCheck("No endpoint answered.");
        const rows: string[] = [];
        let bad = 0;
        for (const symbol of ["USDC", "USDT", "EURC"]) {
          const asset = networks[net].assets[symbol];
          if (!asset) continue;
          const dec = await jsonRpc(url, "eth_call", [{ to: asset.address, data: "0x313ce567" }, "latest"]);
          const sym = await jsonRpc(url, "eth_call", [{ to: asset.address, data: "0x95d89b41" }, "latest"]);
          const decimals = typeof dec.result === "string" && dec.result.length > 2 ? Number(BigInt(dec.result)) : null;
          let onChainSymbol = "";
          if (typeof sym.result === "string" && sym.result.length >= 130) {
            const len = Number(BigInt(`0x${sym.result.slice(66, 130)}`));
            onChainSymbol = Buffer.from(sym.result.slice(130, 130 + len * 2), "hex").toString("utf8");
          }
          // USDT is "USDT0" (spelled with a currency sign) on some networks: the first three letters are what must match.
          const ok = decimals === asset.decimals && onChainSymbol.toUpperCase().includes(symbol.slice(0, 3));
          if (!ok) bad++;
          rows.push(`${ok ? "ok " : "FAIL"} ${symbol} ${asset.address.slice(0, 10)}...: ${decimals ?? dec.error} decimals (app ${asset.decimals}), symbol "${onChainSymbol}"`);
        }
        return { result: bad ? "FAIL" : "PASS", details: rows.join("\n") };
      }
    );
  }

  await rec.run(
    { id: "external.tokens.solana", area: "Token contracts", proves: "The USDC, USDT and EURC mints on Solana report the decimals chain-constants.ts assumes." },
    async () => {
      const urls = fallbacks.solana?.length ? fallbacks.solana : ["https://api.mainnet-beta.solana.com"];
      const rows: string[] = [];
      let bad = 0;
      for (const symbol of ["USDC", "USDT", "EURC"]) {
        const asset = networks.solana.assets[symbol];
        if (!asset) continue;
        let decimals: number | null = null;
        let error = "";
        for (const url of urls) {
          const r = await jsonRpc(url, "getTokenSupply", [asset.address]);
          const d = (r.result as { value?: { decimals?: number } } | undefined)?.value?.decimals;
          if (typeof d === "number") {
            decimals = d;
            break;
          }
          error = r.error;
        }
        const ok = decimals === asset.decimals;
        if (!ok) bad++;
        rows.push(`${ok ? "ok " : "FAIL"} ${symbol} ${asset.address.slice(0, 8)}...: ${decimals ?? error} decimals (app ${asset.decimals})`);
      }
      return { result: bad ? "FAIL" : "PASS", details: rows.join("\n") };
    }
  );

  // ---------------------------------------------------- server fallbacks
  for (const [net, urls] of Object.entries(fallbacks)) {
    const cfg = networks[net];
    if (!cfg || cfg.isTestnet) continue;
    const readTip = async (url: string): Promise<TipReading> => {
      const base = url.replace(/\/$/, "");
      try {
        if (cfg.family === "evm") {
          const id = await jsonRpc(url, "eth_chainId");
          const bn = await jsonRpc(url, "eth_blockNumber");
          const chainOk = typeof id.result === "string" && Number(BigInt(id.result)) === cfg.chainId;
          return { url, tip: chainOk && typeof bn.result === "string" ? BigInt(bn.result) : null, ms: bn.ms, error: chainOk ? bn.error : `chain id ${String(id.result ?? id.error)}` };
        }
        if (cfg.family === "solana") {
          const r = await jsonRpc(url, "getSlot", [{ commitment: "confirmed" }]);
          return { url, tip: typeof r.result === "number" ? BigInt(r.result) : null, ms: r.ms, error: r.error };
        }
        const r =
          net === "tron"
            ? await getJson(`${base}/wallet/getnowblock`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}" })
            : net === "dogecoin"
              ? await getJson(`${base}/network`, { headers: { Accept: "application/json" } })
              : await getJson(`${base}/blocks/tip/height`, { headers: { Accept: "text/plain, application/json" } });
        const tip = !r.ok ? null : net === "tron" || net === "dogecoin" ? parseTipHeightResponse(net, r.json) : parseTipHeightResponse(net as "bitcoin", r.text);
        return { url, tip, ms: r.ms, error: r.ok ? (tip === null ? "no block height in the answer" : "") : r.text.slice(0, 80) || `HTTP ${r.status}` };
      } catch (err) {
        return { url, tip: null, ms: 0, error: describeError(err).slice(0, 100) };
      }
    };
    await rec.run(
      {
        id: `external.server-rpc.${net}`,
        area: "Server fallback endpoints",
        proves: `Every public ${cfg.name} endpoint the server falls back to (rpc-manager.ts) answers with the chain tip (one retry after 2 s), and their tips agree within about two minutes of blocks.`,
      },
      async () => {
        const readings: TipReading[] = [];
        for (const url of urls) {
          let reading = await readTip(url);
          if (reading.tip === null) {
            // A public endpoint can drop one request; a second silence counts.
            await new Promise((r) => setTimeout(r, 2000));
            reading = { ...(await readTip(url)), retried: true };
          }
          readings.push(reading);
        }
        const verdict = judgeFallbackTips(net, readings);
        return { result: verdict.ok ? "PASS" : "FAIL", details: lines(verdict.details) };
      }
    );
  }

  // ------------------------------------------------------------------ TRON
  await rec.run(
    { id: "external.tron.usdt", area: "Token contracts", proves: "USDT on TRON (TR7NHq...Lj6t) reports 6 decimals, through TRON's EVM JSON-RPC and through TronGrid." },
    async () => {
      const rows: string[] = [];
      const results: number[] = [];
      const rpcUrl = "https://tron-evm-rpc.publicnode.com";
      const viaRpc = await jsonRpc(rpcUrl, "eth_call", [{ to: "0xa614f803b6fd780986a42c78ec9c7f77e6ded13c", data: "0x313ce567" }, "latest"]);
      if (typeof viaRpc.result === "string" && viaRpc.result.length > 2) {
        const d = Number(BigInt(viaRpc.result));
        results.push(d);
        rows.push(`${d === 6 ? "ok " : "FAIL"} JSON-RPC ${host(rpcUrl)}: ${d} decimals`);
      } else rows.push(`--  JSON-RPC ${host(rpcUrl)}: ${viaRpc.error}`);
      const grid = await getJson("https://api.trongrid.io/wallet/triggerconstantcontract", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ owner_address: "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb", contract_address: constants.TRON_USDT_CONTRACT, function_selector: "decimals()", visible: true }),
      });
      const hex = (grid.json as { constant_result?: string[] } | null)?.constant_result?.[0];
      if (typeof hex === "string" && /^[0-9a-f]+$/i.test(hex)) {
        const d = Number(BigInt(`0x${hex}`));
        results.push(d);
        rows.push(`${d === 6 ? "ok " : "FAIL"} TronGrid: ${d} decimals`);
      } else rows.push(`--  TronGrid: ${grid.status ? `HTTP ${grid.status}` : grid.text.slice(0, 80)}`);
      const app = networks.tron.assets.USDT?.decimals;
      const ok = results.length > 0 && results.every((d) => d === 6) && app === 6;
      return { result: ok ? "PASS" : "FAIL", details: lines(`App: ${app} decimals.`, rows) };
    }
  );

  // ---------------------------------------------------------------- prices
  const markets = parseMarkets(readFileSync(join(ROOT, "src", "lib", "price-feed.ts"), "utf8"));
  const coins = [...constants.PRICE_QUOTED_CURRENCIES];
  for (const coin of coins) {
    const m = markets[coin];
    await rec.run(
      {
        id: `external.price.${coin}`,
        area: "Price feeds",
        proves: `A live ${coin}/USD price comes from at least one of the sources price-feed.ts asks (Coinbase, Kraken, CoinGecko, Binance${coin === "BTC" ? ", mempool.space" : ""}), and the sources that answer agree within 5%.`,
      },
      async () => {
        if (!m) return { result: "FAIL", details: `price-feed.ts MARKETS has no entry for ${coin} (or its format changed).` };
        const sources: Array<{ name: string; value: number | null; note: string }> = [];
        const pick = async (name: string, url: string, read: (j: unknown) => unknown) => {
          const r = await getJson(url, { headers: { Accept: "application/json" } });
          const v = r.ok ? Number(read(r.json)) : NaN;
          sources.push({ name, value: Number.isFinite(v) && v > 0 ? v : null, note: r.ok ? (Number.isFinite(v) && v > 0 ? "" : "no price in the answer") : r.status ? `HTTP ${r.status}` : r.text.slice(0, 60) });
        };
        await pick("Coinbase", `https://api.coinbase.com/v2/prices/${m.coinbase}-USD/spot`, (j) => (j as { data?: { amount?: string } })?.data?.amount);
        await pick("Kraken", `https://api.kraken.com/0/public/Ticker?pair=${m.kraken}`, (j) => {
          const body = j as { error?: unknown[]; result?: Record<string, { c?: string[] }> };
          if (Array.isArray(body?.error) && body.error.length) return NaN;
          return Object.values(body?.result ?? {})[0]?.c?.[0];
        });
        await pick("CoinGecko", `https://api.coingecko.com/api/v3/simple/price?ids=${m.coingecko}&vs_currencies=usd`, (j) => (j as Record<string, { usd?: number }>)?.[m.coingecko]?.usd);
        if (coin === "BTC") await pick("mempool.space", "https://mempool.space/api/v1/prices", (j) => (j as { USD?: number })?.USD);
        await pick("Binance", `https://api.binance.com/api/v3/ticker/price?symbol=${m.binance}`, (j) => (j as { price?: string })?.price);
        const values = sources.filter((s) => s.value !== null).map((s) => s.value as number);
        const s = spread(values);
        const rows = sources.map((x) => `${x.value !== null ? "ok " : "-- "} ${x.name}: ${x.value !== null ? `$${x.value}` : x.note}`);
        const ok = values.length >= 1 && s <= 0.05;
        return { result: ok ? "PASS" : "FAIL", details: lines(`${values.length} of ${sources.length} sources answered${values.length > 1 ? `, spread ${(s * 100).toFixed(2)}%` : ""}.`, rows) };
      }
    );
  }
  await rec.run(
    { id: "external.price.EUR", area: "Price feeds", proves: "A live EUR/USD rate (0.6 to 2) comes from at least one of Coinbase, Kraken and the ECB (Frankfurter), and they agree within 2%." },
    async () => {
      const rows: string[] = [];
      const values: number[] = [];
      const check = async (name: string, url: string, read: (j: unknown) => unknown) => {
        const r = await getJson(url, { headers: { Accept: "application/json" } });
        const v = Number(r.ok ? read(r.json) : NaN);
        const ok = Number.isFinite(v) && v > 0.6 && v < 2;
        if (ok) values.push(v);
        rows.push(`${ok ? "ok " : "-- "} ${name}: ${ok ? v : r.ok ? "no plausible rate" : r.status ? `HTTP ${r.status}` : r.text.slice(0, 60)}`);
      };
      await check("Coinbase", "https://api.coinbase.com/v2/exchange-rates?currency=EUR", (j) => (j as { data?: { rates?: { USD?: string } } }).data?.rates?.USD);
      await check("Kraken", "https://api.kraken.com/0/public/Ticker?pair=EURUSD", (j) => Object.values((j as { result?: Record<string, { c?: string[] }> }).result || {})[0]?.c?.[0]);
      await check("Frankfurter (ECB)", "https://api.frankfurter.app/latest?from=EUR&to=USD", (j) => (j as { rates?: { USD?: number } }).rates?.USD);
      const s = spread(values);
      return { result: values.length >= 1 && s <= 0.02 ? "PASS" : "FAIL", details: lines(`${values.length} of 3 answered${values.length > 1 ? `, spread ${(s * 100).toFixed(2)}%` : ""}.`, rows) };
    }
  );
  await rec.run(
    { id: "external.fiat-display-rates", area: "Price feeds", proves: "The checkout's local-currency display rates (fiat-rates.ts) load and cover every display currency." },
    async () => {
      const fiat = await import("../../../src/lib/fiat-rates");
      const got = await fiat.getUsdDisplayRates();
      if (!got) return { result: "FAIL", details: "No fiat rate source answered (Coinbase, open.er-api.com, Frankfurter)." };
      const missing = fiat.DISPLAY_FIAT_CODES.filter((c) => !(typeof got.rates[c] === "number" && (got.rates[c] as number) > 0));
      return missing.length
        ? { result: "FAIL", details: `No rate for ${missing.join(", ")}.` }
        : `${fiat.DISPLAY_FIAT_CODES.length} currencies, e.g. EUR ${got.rates.EUR as number}.`;
    }
  );

  rec.finish();
}

main().catch((err) => {
  rec.record({ id: "external.crash", area: "Runner", proves: "The external suite ran to the end." }, "FAIL", describeError(err));
  rec.finish();
});
