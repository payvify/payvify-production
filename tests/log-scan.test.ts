import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOG_SCAN_WINDOW_BLOCKS,
  isLogRangeRefusal,
  scanInWindows,
  splitBlockRange,
} from "../src/lib/log-scan";
import { PUBLIC_WALLET_RPC_LISTS, PUBLIC_WALLET_RPC_URLS } from "../src/lib/chain-constants";

test("a range is split into windows no provider cap of 100 blocks refuses", () => {
  assert.equal(LOG_SCAN_WINDOW_BLOCKS, 100n);
  const windows = splitBlockRange(1000n, 1900n);
  assert.equal(windows.length, 10);
  assert.deepEqual(windows[0], { fromBlock: 1000n, toBlock: 1099n });
  assert.deepEqual(windows[9], { fromBlock: 1900n, toBlock: 1900n });
  for (const w of windows) assert.ok(w.toBlock - w.fromBlock <= 99n);
  // No gap and no overlap: every block is scanned exactly once.
  for (let i = 1; i < windows.length; i++) {
    assert.equal(windows[i].fromBlock, windows[i - 1].toBlock + 1n);
  }
});

test("edge ranges", () => {
  assert.deepEqual(splitBlockRange(5n, 5n), [{ fromBlock: 5n, toBlock: 5n }]);
  assert.deepEqual(splitBlockRange(5n, 4n), []);
  assert.deepEqual(splitBlockRange(0n, 99n), [{ fromBlock: 0n, toBlock: 99n }]);
  assert.equal(splitBlockRange(0n, 100n).length, 2);
  assert.throws(() => splitBlockRange(0n, 10n, 0n));
});

test("windows are scanned a few at a time and results come back in block order", async () => {
  let inFlight = 0;
  let peak = 0;
  const seen: bigint[] = [];
  const logs = await scanInWindows(
    0n,
    949n,
    async (w) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      // Later windows finish first, to prove ordering does not depend on timing.
      await new Promise((r) => setTimeout(r, Number(1000n - w.fromBlock) / 100));
      inFlight--;
      seen.push(w.fromBlock);
      return [w.fromBlock];
    },
    { concurrency: 3 }
  );
  assert.equal(peak, 3);
  assert.equal(seen.length, 10);
  assert.deepEqual(logs, [0n, 100n, 200n, 300n, 400n, 500n, 600n, 700n, 800n, 900n]);
});

test("one failing window fails the scan instead of hiding a gap", async () => {
  await assert.rejects(
    scanInWindows(0n, 499n, async (w) => {
      if (w.fromBlock === 200n) throw new Error("boom");
      return [1];
    }),
    /boom/
  );
});

test("plan and range refusals are recognised, real outages are not", () => {
  // The messages the two providers in use actually return.
  assert.equal(
    isLogRangeRefusal(new Error("Under the Free tier plan, you can make eth_getLogs requests with up to a 10 block range.")),
    true
  );
  assert.equal(isLogRangeRefusal(new Error("eth_getLogs: ranges over 100 blocks are not supported on free plan")), true);
  assert.equal(isLogRangeRefusal(new Error("eth_getLogs block range is too large")), true);
  // viem wraps the provider's text in `details`.
  const wrapped = Object.assign(new Error("RPC Request failed."), {
    details: "query exceeds max block range 1000 for eth_getLogs",
  });
  assert.equal(isLogRangeRefusal(wrapped), true);
  const nested = new Error("request failed", { cause: new Error("logs query range too large") });
  assert.equal(isLogRangeRefusal(nested), true);

  assert.equal(isLogRangeRefusal(new Error("fetch failed")), false);
  assert.equal(isLogRangeRefusal(new Error("HTTP request failed. Status: 503")), false);
  assert.equal(isLogRangeRefusal(new Error("The request took too long to respond.")), false);
  assert.equal(isLogRangeRefusal(new Error("API key disabled, reason: tenant disabled")), false);
  assert.equal(isLogRangeRefusal(undefined), false);
});

test("every network gives the checkout more than one public endpoint, none of them withdrawn", () => {
  for (const [network, urls] of Object.entries(PUBLIC_WALLET_RPC_LISTS)) {
    assert.ok(urls.length >= 2, `${network} needs a fallback`);
    assert.equal(new Set(urls).size, urls.length, `${network} has a duplicate`);
    for (const url of urls) {
      assert.match(url, /^https:\/\//);
      assert.equal(url.includes("polygon-rpc.com"), false, "this endpoint was closed by its operator");
    }
    assert.equal((PUBLIC_WALLET_RPC_URLS as Record<string, string>)[network], urls[0]);
  }
});
