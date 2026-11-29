/**
 * Compares what the application assumes about each chain with what the chains
 * report, and tests the public endpoints the checkout hands to a payer's
 * browser. Read-only.
 *
 *   npm run check:chains
 *
 * A public endpoint can be withdrawn by its operator without notice; this is the
 * check that notices.
 */
import { createPublicClient, http, parseAbi } from "viem";

let problems = 0;
function report(ok: boolean, line: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${line}`);
  if (!ok) problems++;
}

async function browserStyleChainId(url: string): Promise<{ chainId: number | null; cors: boolean; note: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://payvify.io" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: AbortSignal.timeout(15000),
    });
    const allow = res.headers.get("access-control-allow-origin") || "";
    const cors = allow === "*" || allow === "https://payvify.io";
    const json = (await res.json().catch(() => ({}))) as { result?: string; error?: { message?: string } | string };
    if (!json.result) {
      const message = typeof json.error === "string" ? json.error : json.error?.message || `HTTP ${res.status}`;
      return { chainId: null, cors, note: message.slice(0, 80) };
    }
    return { chainId: Number(BigInt(json.result)), cors, note: "" };
  } catch (err) {
    return { chainId: null, cors: false, note: err instanceof Error ? err.message.slice(0, 80) : "unreachable" };
  }
}

async function main() {
  const { ALL_SUPPORTED_NETWORKS, PUBLIC_WALLET_RPC_LISTS } = (await import("../src/lib/chain-constants")) as any;
  const erc20 = parseAbi(["function decimals() view returns (uint8)", "function symbol() view returns (string)"]);

  for (const net of ["base", "polygon", "arbitrum", "bsc"]) {
    const expectedChainId: number = ALL_SUPPORTED_NETWORKS[net].chainId;
    const urls: string[] = [...PUBLIC_WALLET_RPC_LISTS[net]];
    console.log(`[${net}] chain id ${expectedChainId}`);

    let working = 0;
    let firstWorking = "";
    for (const url of urls) {
      const r = await browserStyleChainId(url);
      const ok = r.chainId === expectedChainId && r.cors;
      if (ok) {
        working++;
        firstWorking ||= url;
      }
      // One endpoint being rate-limited at this moment is not a fault; none working is.
      console.log(`   ${ok ? "ok " : "-- "} checkout endpoint ${new URL(url).host}${ok ? "" : " — " + (r.note || (r.cors ? "wrong chain" : "no CORS header"))}`);
    }
    report(working >= 1, `${working} of ${urls.length} public endpoints usable from a browser`);
    const primary = await browserStyleChainId(urls[0]);
    report(primary.chainId === expectedChainId && primary.cors, "the first endpoint in the list (the one offered to wallets) works");

    if (!firstWorking) continue;
    const client = createPublicClient({ transport: http(firstWorking, { timeout: 20000 }) });
    for (const symbol of ["USDC", "USDT", "EURC"]) {
      const asset = ALL_SUPPORTED_NETWORKS[net].assets[symbol];
      if (!asset) continue; // not issued on this network
      try {
        const [decimals, onChainSymbol] = await Promise.all([
          client.readContract({ address: asset.address, abi: erc20, functionName: "decimals" }),
          client.readContract({ address: asset.address, abi: erc20, functionName: "symbol" }),
        ]);
        report(Number(decimals) === asset.decimals, `${symbol} ${asset.address.slice(0, 10)}… has ${decimals} decimals on-chain (app: ${asset.decimals}), symbol ${onChainSymbol}`);
      } catch (err) {
        report(false, `${symbol} could not be read: ${err instanceof Error ? err.message.slice(0, 80) : err}`);
      }
    }
  }

  console.log("[solana]");
  for (const symbol of ["USDC", "USDT", "EURC"]) {
    const asset = ALL_SUPPORTED_NETWORKS.solana.assets[symbol];
    let decimals: number | null = null;
    for (const url of ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"]) {
      try {
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenSupply", params: [asset.address] }), signal: AbortSignal.timeout(15000) });
        const json = (await res.json()) as { result?: { value?: { decimals?: number } } };
        if (typeof json.result?.value?.decimals === "number") {
          decimals = json.result.value.decimals;
          break;
        }
      } catch {
        // next endpoint
      }
    }
    report(decimals === asset.decimals, `${symbol} mint has ${decimals} decimals on-chain (app: ${asset.decimals})`);
  }

  console.log(problems === 0 ? "chain configuration matches the chains" : `${problems} PROBLEM(S)`);
}

main()
  .catch((err) => {
    problems++;
    console.log("ERR", err instanceof Error ? err.message : err);
  })
  .finally(() => process.stdout.write("", () => process.exit(problems === 0 ? 0 : 1)));
