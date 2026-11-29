// Finds a real USDC transfer made about 650 blocks ago on each EVM network and
// asks the server's verifier to find it by scanning logs: once with only the
// configured RPC providers, once with the full production order. Read-only, and
// nothing is recorded against the endpoints.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { createPublicClient, http, parseAbiItem } from "viem";
let failed = 0;
function check(ok: boolean, label: string) { console.log(`${ok ? "   ok " : "   FAIL"} ${label}`); if (!ok) failed++; }
async function main() {
  const { loadCandidatesForChain, invalidateRpcPoolCache } = await import("../../src/lib/rpc-manager");
  const constants = (await import("../../src/lib/chain-constants")) as any;
  const { verifyInvoiceOnChain } = await import("../../src/lib/chains");
  const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
  const pool = ((globalThis as any).__payvifyRpcPoolCache ||= new Map());
  const scanUrl: Record<string, string> = { base: "https://base-rpc.publicnode.com", polygon: "https://polygon-bor-rpc.publicnode.com", arbitrum: "https://arb1.arbitrum.io/rpc", bsc: "https://bsc-rpc.publicnode.com" };
  for (const net of ["base", "polygon", "arbitrum", "bsc"] as const) {
    invalidateRpcPoolCache(net);
    const all = (await loadCandidatesForChain(net)) as any[];
    const configured = all.filter((c) => c.id).map((c) => ({ ...c, id: null, inCooldown: false, failureCount: 0 })).sort((a, b) => a.priority - b.priority);
    const everything = all.map((c) => ({ ...c, id: null }));
    const token = constants.ALL_SUPPORTED_NETWORKS[net].assets.USDC.address;

    // A real USDC transfer made roughly 650 blocks ago stands in for a payment
    // that arrived while nobody was watching the checkout.
    const client = createPublicClient({ transport: http(scanUrl[net], { timeout: 20000 }) });
    const latest = await client.getBlockNumber();
    let pick: any = null;
    for (let back = 700n; back >= 560n && !pick; back -= 20n) {
      const logs = await client.getLogs({ address: token, event: transfer, fromBlock: latest - back, toBlock: latest - back + 19n });
      pick = logs.find((l) => (l.args.value ?? 0n) > 1_000_000n) || null;
    }
    if (!pick) { console.log(`${net}: no real transfer found to test with`); failed++; continue; }
    const invoice = { network: net, settlementMode: "direct_p2p" as const, tokenAddress: token, merchantWallet: pick.args.to as string, routerAddress: null, invoiceBytes32: "0x" + "22".repeat(32), expectedUnits: (pick.args.value as bigint).toString(), createdBlock: String(pick.blockNumber - 3n) };
    const age = (await client.getBlockNumber()) - pick.blockNumber;
    console.log(`[${net}] real transfer ${pick.transactionHash.slice(0, 10)}… made ${age} blocks ago`);

    for (const [label, candidates] of [["only your configured providers (" + configured.map((c) => new URL(c.url).host.split(".").slice(-2).join(".")).join(", ") + ")", configured], ["the full production order", everything]] as const) {
      pool.set(net, { expiresAt: Date.now() + 600_000, candidates });
      const t = Date.now();
      let r: any = null;
      let err = "";
      try { r = await verifyInvoiceOnChain(invoice); } catch (e: any) { err = String(e.shortMessage || e.message).replace(/https?:\/\/\S+/g, "<url>").slice(0, 100); }
      check(Boolean(r?.matched) && r.txHash?.toLowerCase() === pick.transactionHash.toLowerCase() && r.status === "paid", `found by the scan using ${label} in ${Date.now() - t}ms${err ? " — " + err : ""}`);
    }
    // Not found for an invoice of a different amount.
    pool.set(net, { expiresAt: Date.now() + 600_000, candidates: configured });
    const other = await verifyInvoiceOnChain({ ...invoice, expectedUnits: (BigInt(invoice.expectedUnits) + 1n).toString() });
    check(other.matched === false, "and not for an invoice of a different amount");
  }
  console.log(failed === 0 ? "REAL-PROVIDER SCAN PASSED" : `${failed} CHECK(S) FAILED`);
}
main().catch((e) => { failed++; console.log("ERR", e instanceof Error ? e.message.slice(0, 300) : e); }).finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
