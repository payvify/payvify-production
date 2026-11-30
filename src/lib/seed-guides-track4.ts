import type { SeedGuideDefinition } from "./seed-guides-track1";

export const SEED_GUIDES_TRACK_4: SeedGuideDefinition[] = [
  {
    id: "gde_t4_01_payvify_router_solidity",
    slug: "payvify-router-atomic-split-smart-contract-architecture",
    title:
      "Inside PayvifyRouter: Engineering Zero-Custody Atomic {{net_percent}} / {{fee_percent}} On-Chain Settlement",
    subtitle:
      "Deep Solidity architectural walkthrough of PayvifyRouter.sol: enforcing a $0.00 contract balance invariant, {{fee_bps}}-bps integer math, immutable 5% fee caps, SafeERC20 + ReentrancyGuard protections, and indexed event logs.",
    meta_title:
      "Inside PayvifyRouter.sol: Atomic 99.5% / 0.5% Smart Contract Architecture",
    meta_description:
      "Expert smart contract engineering guide dissecting PayvifyRouter.sol: zero-custody TVL invariants, basis-points math, SafeERC20, reentrancy guards, and event logs.",
    difficulty_level: "expert",
    learning_track: "security",
    track_order: 1,
    estimated_minutes: 18,
    prerequisites: [
      "Working fluency in Solidity ^0.8.20, EVM storage layouts, and OpenZeppelin v5 primitives",
      "Familiarity with ERC-20 allowance/transferFrom flows (Guide #13)",
      "Access to contracts/PayvifyRouter.sol for line-by-line inspection",
    ],
    key_takeaways: [
      "PayvifyRouter enforces a strict Zero-TVL Invariant: ERC-20 balanceOf(address(router)) equals 0 before and after every transaction, completely eliminating pooled vault honeypot risk.",
      "Integer basis-points arithmetic (BPS_DENOMINATOR = 10000, feeBps = 50) paired with merchantAmount = totalAmount - feeAmount guarantees zero dust loss across every possible uint256 payment size.",
      "A hardcoded Solidity constant MAX_FEE_BPS = 500 (5.00%) and the complete absence of withdraw(), sweep(), or upgradeable proxy delegates cryptographically bound owner privilege.",
      "Checks-Effects-Interactions ordering (setting processedInvoices[invoiceId] = true prior to SafeERC20.safeTransferFrom) combined with OpenZeppelin ReentrancyGuard neutralizes reentrancy and ERC-777 hook attacks.",
    ],
    intro_markdown: `Most historical exploits in Web3 payment processors stem from a single flawed design choice: **accumulating merchant balances inside a pooled smart contract vault** where merchants must later call \`withdraw()\`. Pooled vaults turn a payment processor into a multi-million-dollar honeypot—one subtle accounting bug, compromised proxy admin key, or reentrancy callback can drain every merchant's unsettled revenue in a single block.

Payvify eliminates vault risk at the root through **\`PayvifyRouter.sol\`**, an audited pass-through atomic splitter deployed across [Base](/networks/base), [Polygon](/networks/polygon), [Arbitrum One](/networks/arbitrum), [BNB Smart Chain](/networks/bnb-chain), and Base Sepolia. Instead of holding funds, \`PayvifyRouter\` executes two direct peer-to-peer \`safeTransferFrom\` calls inside the buyer's transaction—routing **{{net_percent}}** (\`{{net_bps}} bps\`) straight from \`msg.sender\` to \`merchant\` and **{{fee_percent}}** (\`{{fee_bps}} bps\`) to \`treasuryWallet\`—so the contract's resting balance remains **\$0.00 at every block height**.

Walk through the 6 architectural steps below to audit every invariant, custom error, storage slot, and event signature inside [Payvify's Cryptographic Security Architecture](/security).`,
    steps: [
      {
        step_number: 1,
        title: "Verify the Zero-TVL Pass-Through Invariant vs. Custodial Vault Contracts",
        body_markdown: `In a custodial or semi-custodial splitter, tokens flow \`Payer -> VaultContract\` in Transaction A and \`VaultContract -> Merchant\` in Transaction B. By contrast, inspect lines 107–113 of \`PayvifyRouter.sol\`: tokens never even enter \`address(this)\`! Both \`safeTransferFrom\` calls move tokens directly from \`msg.sender\` (the buyer) to the two external destination addresses in a single EVM execution frame:

\`\`\`solidity
IERC20 paymentToken = IERC20(token);

if (merchantAmount > 0) {
    paymentToken.safeTransferFrom(msg.sender, merchant, merchantAmount);
}

if (feeAmount > 0) {
    paymentToken.safeTransferFrom(msg.sender, treasuryWallet, feeAmount);
}
\`\`\`

If either transfer reverts (for example, insufficient buyer balance, insufficient ERC-20 allowance, or a paused token contract), the **entire EVM transaction reverts atomically**—meaning neither leg settles partially and \`processedInvoices[invoiceId]\` rolls back cleanly.`,
        verification:
          "Query USDC.balanceOf(routerAddress) on Base Sepolia before and immediately after executing processPayment to verify the router contract holds 0 token units.",
      },
      {
        step_number: 2,
        title: "Audit Basis-Points Integer Math and Dust-Free Remainder Conservation",
        body_markdown: `Solidity intentionally omits floating-point types to guarantee bit-for-bit determinism across every EVM validator node. \`PayvifyRouter\` expresses fees in integer **basis points** (\`1 bps = 0.01%\`, \`50 bps = 0.50%\`, \`10,000 bps = 100.00%\`) compiled under Solidity \`^0.8.20\` built-in checked overflow arithmetic:

\`\`\`solidity
uint256 public constant BPS_DENOMINATOR = 10000;
uint256 public constant MAX_FEE_BPS = 500; // Immutable 5.00% hard ceiling
uint256 public feeBps = 50;                // 0.50% default platform fee

uint256 feeAmount = (totalAmount * feeBps) / BPS_DENOMINATOR;
uint256 merchantAmount = totalAmount - feeAmount;
\`\`\`

Notice why computing \`merchantAmount = totalAmount - feeAmount\` (rather than \`(totalAmount * 9950) / 10000\`) is critical: when \`totalAmount\` is not evenly divisible by \`10,000\` (such as \`1000001\` micro-USDC), integer division truncates \`feeAmount\` downward in favor of the merchant, and subtraction guarantees the strict conservation law \`merchantAmount + feeAmount === totalAmount\` with **zero stranded micro-units**.`,
        verification:
          "Call quoteSplit(1000001) on PayvifyRouter (with feeBps = 50) and verify feeAmount = 5000, merchantAmount = 995001, and 5000 + 995001 === 1000001.",
      },
      {
        step_number: 3,
        title: "Enforce Non-Standard Token Compatibility With OpenZeppelin SafeERC20",
        body_markdown: `According to the EIP-20 specification, \`transferFrom(address,address,uint256)\` must return a \`bool\`. However, legacy Tether (\`USDT\`) deployments and several bridged token contracts omit the boolean return value (` + "`void`" + `), causing standard Solidity \`IERC20(token).transferFrom(...)\` ABI decoding to revert on valid transfers—or, conversely, some older tokens return \`false\` on failure without reverting!

Wrapping \`IERC20\` with OpenZeppelin's \`using SafeERC20 for IERC20\` solves both anomalies simultaneously by inspecting low-level \`call\` return data length: if \`returndata.length == 0\`, it succeeds as long as the call did not revert; if \`returndata.length > 0\`, it decodes \`bool\` and reverts if \`false\`.`,
        verification:
          "Confirm contracts/PayvifyRouter.sol imports SafeERC20 and invokes paymentToken.safeTransferFrom rather than raw transferFrom.",
      },
      {
        step_number: 4,
        title: "Layer Checks-Effects-Interactions (CEI) With ReentrancyGuard and Token Whitelisting",
        body_markdown: `Even though standard [USDC](/accept/usdc) and [USDT](/accept/usdt) do not execute arbitrary recipient hooks, malicious ERC-777 or bespoke callback tokens can re-enter a contract mid-transfer if an attacker passes a crafted \`token\` address. \`PayvifyRouter.processPayment\` closes reentrancy through **three independent layers**:
1. **\`nonReentrant\` Mutex (\`ReentrancyGuard\`):** Reverts any nested call into \`processPayment\` within the same call stack.
2. **\`whitelistedTokens[token]\` Gate:** Rejects arbitrary attacker-deployed contracts via \`TokenNotWhitelisted(token)\` before any external call is made.
3. **Strict CEI Ordering:** Validates inputs and writes \`processedInvoices[invoiceId] = true;\` to storage **before** invoking \`safeTransferFrom\`, guaranteeing an \`invoiceId\` can never be settled twice.`,
        verification:
          "Attempt to call processPayment twice with the exact same bytes32 invoiceId and confirm the second call reverts immediately with custom error InvoiceAlreadyProcessed(invoiceId).",
      },
      {
        step_number: 5,
        title: "Structure Indexed PaymentRouted Events for Deterministic Off-Chain Indexing",
        body_markdown: `EVM transaction logs store up to 4 \`bytes32\` topics (\`topic[0]\` = \`keccak256\` event signature, plus up to 3 \`indexed\` parameters) in block header Bloom filters for \`O(1)\` filtering, while unindexed fields encode compactly in \`log.data\`:

\`\`\`solidity
event PaymentRouted(
    bytes32 indexed invoiceId,
    address indexed merchant,
    address indexed payer,
    address token,
    uint256 totalAmount,
    uint256 merchantAmount,
    uint256 feeAmount
);
\`\`\`

Indexing \`invoiceId\`, \`merchant\`, and \`payer\` allows Payvify's \`verifyInvoiceOnChain\` engine—as well as any merchant running their own independent archive node or Dune/Subgraph indexer—to prove cryptographically that a specific \`invoiceId\` paid the exact \`merchant\` wallet in the exact \`token\` for \`totalAmount\`.`,
        verification:
          "Decode a PaymentRouted transaction receipt log in Viem using decodeEventLog and confirm topics[1] matches invoice.invoice_bytes32 and args.merchant matches invoice.merchant_wallet.",
      },
      {
        step_number: 6,
        title: "Verify Bounded Governance: Immutable Fee Caps and Non-Upgradeable Code",
        body_markdown: `When enterprise merchants audit a third-party smart contract, their primary question is: *"What is the worst-case blast radius if the contract \`owner\` key were ever compromised?"* In \`PayvifyRouter.sol\`:
- **No Proxy Upgradeability:** The contract is immutable bytecode—there is no \`TransparentUpgradeableProxy\` or \`UUPS\` \`upgradeTo\` function that could swap in malicious logic.
- **No Custody or Allowance Drain:** Users approve only \`exactUnits\` per checkout (see [Guide #13](/guides/viem-wagmi-custom-web3-checkout-integration)), and the contract has zero functions capable of pulling arbitrary user balances without \`msg.sender\` initiating \`processPayment\`.
- **Hardcoded \`MAX_FEE_BPS = 500\`:** Even \`onlyOwner\` \`setFeeBps\` reverts via \`FeeExceedsMaximumCap\` if called with any value above \`500\` (\`5.00%\`), mathematically preventing predatory 99% fee rug-pulls.`,
        verification:
          "Audit all onlyOwner functions in PayvifyRouter.sol (setFeeBps, setTreasuryWallet, setTokenWhitelist) and confirm zero functions can access past settlements or arbitrary user wallets.",
      },
    ],
    deep_dive_markdown: `## Smart Contract Security Comparison: Pooled Vault vs. Atomic Router vs. Direct P2P

Understanding how on-chain settlement topologies differ explains why Payvify combines \`PayvifyRouter\` with \`Direct P2P\` fallback.

| Architectural Property | Custodial / Pooled Vault Contract | \`PayvifyRouter.sol\` (\`router_split\`) | \`Direct P2P\` (\`direct_p2p\`) |
| :--- | :--- | :--- | :--- |
| **Resting Contract Balance (TVL)** | High (\$100k–\$50M+ honeypot) | **\$0.00** at all times | **\$0.00** (no contract intermediary) |
| **Merchant Payout Latency** | Manual \`withdraw()\` + extra gas tx | **Instant** (same block as buyer tx) | **Instant** (same block as buyer tx) |
| **{{fee_percent}} Fee Collection** | Deducted inside vault ledger | **Atomic** on-chain \`safeTransferFrom\` | Micro-amount reconciliation |
| **On-Chain \`invoiceId\` Binding** | Internal DB or contract mapping | Cryptographic \`bytes32 invoiceId\` log | Deterministic 4-decimal unit offset |
| **Counterfeit Token Protection** | Varies by implementation | Enforced on-chain (\`whitelistedTokens\`) + RPC | Enforced by RPC receipt \`token_address\` |
| **Buyer Wallet UX** | 1–2 signatures | \`approve\` + \`processPayment\` (1 batch on EIP-5792) | 1 \`transfer\` signature or CEX QR scan |

### Gas Optimization Details Inside \`PayvifyRouter.sol\`
Every opcode in \`PayvifyRouter.sol\` is tuned to keep Layer-2 buyer gas costs below **\$0.01**:
- **Solidity Custom Errors (\`error TokenNotWhitelisted(address)\`):** Saves ~24,000 deployment gas and cheaper runtime revert encoding compared to legacy \`require(cond, "long ASCII revert string")\` storage strings.
- **\`unchecked { ++i; }\` Constructor Loop:** Eliminates redundant overflow checks inside bounded token-whitelist initialization.
- **Single Storage Write Per Invoice:** \`processedInvoices[invoiceId] = true\` writes exactly one \`SSTORE\` slot (\`20,000\` gas), avoiding bloated on-chain struct arrays while emitting rich \`CALLDATA\`/\`LOG4\` event fields (\`375\` gas base + \`8\` gas/byte) for off-chain indexing.`,
    faqs: [
      {
        question: "Can PayvifyRouter ever freeze or claw back USDC after processPayment completes?",
        answer:
          "No. PayvifyRouter has zero custody and zero post-settlement control—the {{net_percent}} merchant share lands directly inside the merchant's own EOA or Safe multisig wallet during processPayment. Payvify cannot pause, reverse, or move funds sitting in your wallet.",
      },
      {
        question: "What happens if feeBps is set to 0 during a promotional zero-fee campaign?",
        answer:
          "PayvifyRouter.sol explicitly guards 'if (feeAmount > 0)' before executing the treasury transfer! When feeBps == 0 (for example, during a promotional campaign configured in /admin), feeAmount evaluates to 0, merchantAmount equals 100% of totalAmount, and the second safeTransferFrom is skipped entirely—saving the buyer an extra ~15,000 gas.",
      },
      {
        question: "Why does PayvifyRouter check whitelistedTokens on-chain if Payvify's backend also checks token_address?",
        answer:
          "Defense in depth. Whitelisting official USDC, USDT, and EURC contract addresses on-chain prevents anyone from calling PayvifyRouter directly with a malicious reentrant ERC-777 contract or spoofing PaymentRouted events for worthless tokens to confuse external third-party block explorer indexers.",
      },
      {
        question: "Who should hold the Ownable owner role on mainnet PayvifyRouter deployments?",
        answer:
          "After deploying PayvifyRouter from an ephemeral deployer account (see Guide #20), immediately call transferOwnership(gnosisSafeAddress) so administrative actions (setFeeBps <= 500, setTreasuryWallet, setTokenWhitelist) require a 2-of-3 or 3-of-5 hardware multisig quorum rather than a single private key.",
      },
    ],
    sources: [
      {
        label: "OpenZeppelin Contracts v5 — SafeERC20 & ReentrancyGuard Implementation",
        url: "https://docs.openzeppelin.com/contracts/5.x/api/token/erc20#SafeERC20",
      },
      {
        label: "Consensys Smart Contract Best Practices — Checks-Effects-Interactions Pattern",
        url: "https://consensys.github.io/smart-contract-best-practices/development-recommendations/general/external-calls/",
      },
      {
        label: "Solidity v0.8.20 Documentation — Checked Arithmetic & Custom Errors",
        url: "https://docs.soliditylang.org/en/v0.8.20/control-structures.html#panic-via-assert-and-error-via-require",
      },
      {
        label: "Ethereum Yellow Paper — LOG0..LOG4 Opcode Gas Costs & Bloom Topics",
        url: "https://ethereum.github.io/yellowpaper/paper.pdf",
      },
    ],
    related_links: [
      { label: "Cryptographic Security Architecture", href: "/security" },
      {
        label: "Compare Non-Custodial vs. Custodial",
        href: "/compare/non-custodial-vs-custodial",
      },
      {
        label: "Guide #13: Viem PayvifyRouter Integration",
        href: "/guides/viem-wagmi-custom-web3-checkout-integration",
      },
      {
        label: "Guide #18: Preventing Replay & Spoofing Attacks",
        href: "/guides/preventing-replay-attacks-chain-spoofing-payment-gateways",
      },
    ],
    author_name: "Payvify Security Engineering",
    author_role: "Principal Solidity & Protocol Auditor",
    reviewer_name: "Payvify Protocol Engineering",
    reviewer_role: "Chief Systems Architect",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t4_02_multi_rpc_failover",
    slug: "multi-rpc-failover-circuit-breaker-engineering",
    title:
      "Multi-RPC Failover and Circuit Breakers: Achieving 99.99% Verification Uptime Across EVM Chains",
    subtitle:
      "How Payvify engineers zero-downtime on-chain payment verification: prioritized multi-provider RPC pools, HTTP 429/401/503 fault classification, sliding 5m/15m/60m circuit breakers, half-open recovery probes, and AES-256-GCM URL masking.",
    meta_title:
      "Multi-RPC Failover & Circuit Breaker Engineering for Web3 Gateways | Payvify",
    meta_description:
      "Deep infrastructure guide to building multi-provider EVM RPC failover pools with sliding circuit breakers, stale-head detection, and encrypted endpoint storage.",
    difficulty_level: "expert",
    learning_track: "security",
    track_order: 2,
    estimated_minutes: 17,
    prerequisites: [
      "Understanding of JSON-RPC 2.0 EVM methods (eth_getTransactionReceipt, eth_blockNumber, eth_chainId)",
      "Super Admin access to /admin -> Multi-RPC Pool & Circuit Breakers (or familiarity with /status)",
      "Dedicated RPC provider accounts (e.g., Alchemy, Chainstack, QuickNode, or dRPC) for high-volume mainnet traffic",
    ],
    key_takeaways: [
      "Binding a crypto payment processor to a single RPC URL creates a single point of failure: provider rate limits (HTTP 429), expired API quotas (HTTP 401/403), regional BGP incidents, or lagging archive nodes will stall live checkouts.",
      "Payvify's rpc-manager.ts enforces a 4,500ms per-attempt timeout across prioritized Primary, Secondary, and Public Fallback endpoints—automatically quarantining degraded nodes via 5m, 15m, and 60m sliding circuit breakers.",
      "Authentication and monthly quota exhaustion faults (401/403/quota exceeded) bypass progressive retries and trigger an immediate 60-minute quarantine so dead keys add zero latency to active checkouts.",
      "Provider URLs containing secret path tokens are encrypted at rest via AES-256-GCM and scrubbed via sanitizeRpcErrorMessage + maskRpcUrl before any diagnostic string touches SQLite or admin UI responses.",
    ],
    intro_markdown: `When a customer sends \$2,500 USDC on [Base](/networks/base) or [Arbitrum One](/networks/arbitrum), the blockchain itself confirms the block in under 2 seconds—yet if your payment gateway relies on a single hardcoded RPC URL (\`process.env.BASE_RPC_URL\`), **your checkout is only as reliable as that single HTTP endpoint**. During NFT mints, volatile market spikes, or monthly API quota rollovers, single-provider Web3 backends routinely suffer HTTP \`429 Too Many Requests\`, \`503 Service Unavailable\`, or silent "lagging node" desynchronization where \`eth_getTransactionReceipt\` returns \`null\` for an already-mined payment.

Payvify solves Web3 infrastructure reliability with a dedicated **Multi-RPC Failover & Circuit Breaker Engine** (\`src/lib/rpc-manager.ts\`, surfaced live on [\`/status\`](/status) and configurable inside \`/admin\`). By layering prioritized multi-vendor pools (e.g., Chainstack Primary + Alchemy Secondary + PublicNode Tertiary Fallback) with sub-5-second timeouts, fault-aware cooldown timers, and encrypted URL hygiene, payment verification achieves **99.99% composite availability** even if an entire upstream RPC vendor goes dark.

Follow the 5 engineering steps below to configure, audit, and stress-test multi-provider EVM RPC failover pools.`,
    steps: [
      {
        step_number: 1,
        title: "Architect Vendor-Diverse Primary, Secondary, and Fallback Tiers Per Chain",
        body_markdown: `Never assign two endpoints from the same underlying cloud/node provider as Priority 1 and Priority 2! If your Alchemy account hits its monthly Compute Unit cap, both Alchemy URLs fail simultaneously. Structure each supported network (\`base\`, \`polygon\`, \`arbitrum\`, \`bsc\`, \`base_sepolia\`) across **independent infrastructure operators**:
- **Priority 1 (Primary Dedicated Node):** Low-latency dedicated endpoint (e.g., Chainstack or Alchemy Growth) handling ~99% of normal \`eth_getTransactionReceipt\` traffic.
- **Priority 2 (Secondary Independent Vendor):** Separate provider (e.g., QuickNode or dRPC) on an independent billing account and cloud region.
- **Priority 3 (Automatic Public Fallback):** Hardcoded zero-auth public aggregator (\`mainnet.base.org\`, \`base-rpc.publicnode.com\`) appended automatically by \`loadCandidatesForChain\` if all database-configured nodes enter cooldown.`,
        verification:
          "Open /admin -> Multi-RPC Pool and verify each mainnet chain has at least two distinct provider domains ordered Priority 1 and Priority 2.",
      },
      {
        step_number: 2,
        title: "Classify Transient Faults vs. Hard Quota Failures With Sliding Cooldowns",
        body_markdown: `Treating every RPC error identically wastes latency: retrying an expired API key (\`401 Unauthorized\`) every 30 seconds adds unnecessary timeout delays, whereas quarantining a node for an hour after a single transient TCP reset is overly aggressive. Inspect Payvify's exact fault-classification logic in \`rpc-manager.ts\`:

\`\`\`ts
const RPC_ATTEMPT_TIMEOUT_MS = 4500;
const POOL_CACHE_TTL_MS = 30_000;

function isAuthOrQuotaExhaustedError(errorMsg: string): boolean {
  return /\\b(401|403|unauthorized|forbidden|invalid api key|project id|quota exceeded|plan limit|monthly limit)\\b/i.test(
    errorMsg
  );
}

function computeCooldownMinutes(nextFailureCount: number, errorMsg: string): number {
  // Hard credential or monthly quota failure -> immediate 60-minute quarantine
  if (isAuthOrQuotaExhaustedError(errorMsg)) {
    return 60;
  }
  // Sliding backoff for transient 429 / 503 / 4.5s timeout faults
  if (nextFailureCount <= 1) return 5;
  if (nextFailureCount === 2) return 15;
  return 60;
}
\`\`\`

Whenever an endpoint fails during \`executeWithRpcFailover\`, Payvify increments \`failure_count\`, sets \`status = 'cooldown'\` with \`cooldown_until = now + cooldownMinutes\`, invalidates the 30-second in-memory pool cache (\`invalidateRpcPoolCache(chainKey)\`), and **instantly retries the exact Viem operation on Priority 2 within the same HTTP request**!`,
        verification:
          "Use the interactive 'Simulate HTTP 429 Failover' telemetry diagram on /status (or /admin -> Test RPC) to observe sub-second promotion from Primary to Secondary.",
      },
      {
        step_number: 3,
        title: "Implement Half-Open Recovery Probes and Last-Resort Emergency Ordering",
        body_markdown: `How does a quarantined Priority 1 endpoint rejoin active traffic once the upstream provider recovers? Payvify implements the classic **Closed -> Open (Cooldown) -> Half-Open -> Closed** circuit breaker state machine:
1. **Closed (\`healthy\`):** \`cooldown_until IS NULL\`; serves traffic in strict \`priority ASC\` order.
2. **Open (\`cooldown\`):** \`cooldown_until > now\`; moved out of the primary candidate list into \`coolingDown[]\`.
3. **Half-Open Probe:** Once \`cooldown_until <= now\`, \`loadCandidatesForChain\` re-admits the node into \`activeHealthyOrHalfOpen[]\`. On its very next successful RPC response, \`recordRpcSuccess\` resets \`failure_count = 0\`, \`cooldown_until = NULL\`, \`last_error = NULL\`, and records fresh \`last_latency_ms\` + \`last_block_number\`.
4. **Total Regional Outage Safety Net:** Even if *every* configured node is currently in \`cooldown\`, Payvify appends \`coolingDown\` after \`activeHealthyOrHalfOpen\` + \`PUBLIC_FALLBACK_URLS\` so verification still attempts recovery rather than failing closed prematurely.`,
        verification:
          "Verify in rpc-manager.ts that a successful health probe resets failure_count = 0 and status = 'healthy' automatically.",
      },
      {
        step_number: 4,
        title: "Detect Silent Stale-Block Desynchronization and Chain ID Mismatches",
        body_markdown: `An HTTP \`200 OK\` response from an RPC node does **not** guarantee the node is healthy! A stuck EVM client whose peer discovery stalled 400 blocks ago still returns HTTP \`200\` with \`result: null\` on \`eth_getTransactionReceipt\`—causing valid customer payments to look "unfound."

Guard against zombie RPC nodes with two active invariants:
- **Chain ID Verification (\`eth_chainId\`):** Admin RPC health probes verify the returned chain ID matches \`SUPPORTED_NETWORKS[chainKey].chain.id\` (preventing an operator from accidentally pasting an Arbitrum URL into the Base pool!).
- **Receipt Miss Escalation:** When verifying a freshly submitted \`tx_hash\` and Priority 1 returns \`TransactionReceiptNotFoundError\` (because Priority 1 lags the sequencer tip by 1–2 blocks), retry against Priority 2 before telling the checkout client the transaction is still indexing.`,
        verification:
          "Run 'Probe All Chains' in /admin -> Multi-RPC Pool and confirm last_block_number advances monotonically across all 5 EVM chains.",
      },
      {
        step_number: 5,
        title: "Encrypt RPC URLs at Rest (AES-256-GCM) and Scrub Secret Tokens From Error Logs",
        body_markdown: `Commercial RPC URLs embed your secret billing key directly inside the URL path—for example, \`https://base-mainnet.g.alchemy.com/v2/alcht_9f8a7b6c5d4e...\`. Storing raw URLs in plaintext database columns or letting Viem's raw \`HttpRequestError\` messages land in \`rpc_endpoints.last_error\` leaks paid credentials to anyone viewing operational logs!

Payvify enforces two mandatory cryptographic safeguards:
1. **At-Rest Encryption:** Every URL in \`rpc_endpoints.encrypted_url\` is encrypted with \`256-bit AES-256-GCM\` (random 96-bit IV + 128-bit authentication tag) and decrypted only in server memory inside \`rpc-manager.ts\`.
2. **Error Sanitization (\`sanitizeRpcErrorMessage\` + \`maskRpcUrl\`):** Every caught exception is scrubbed with regex replacement (\`https://base-mainnet.g.alchemy.com/v2/alcht_9f...\` -> \`https://base-mainnet.g.alchemy.com/***\`) before persisting \`last_error\` or returning JSON to \`/admin\`.`,
        verification:
          "Inspect SELECT encrypted_url, last_error FROM rpc_endpoints in ./data/payvify.db to confirm zero plaintext https:// provider tokens are stored.",
      },
    ],
    deep_dive_markdown: `## Composite Availability Math & Timeout Budget Engineering

Why does a 3-provider Multi-RPC pool transform checkout reliability? Suppose a single commercial RPC vendor delivers \`99.5%\` effective availability (accounting for brief rate-limit spikes and maintenance windows). Assuming independent failure domains:
- **Single RPC Endpoint:** \`99.50%\` availability (~43.8 hours of degraded checkout verification per year).
- **Dual-Vendor Pool (Primary + Secondary):** \`1 - (0.005 * 0.005) = 99.9975%\` availability (~13 minutes/year).
- **Tri-Tier Pool (Primary + Secondary + Public Fallback):** \`99.99998%\` composite availability!

| Failure Class | Example Upstream Signal | Attempt Timeout | Cooldown Assigned | Checkout Impact |
| :--- | :--- | :---: | :---: | :--- |
| **Burst Rate Limit** | \`HTTP 429 Too Many Requests\` | Immediate (<150ms) | \`5m -> 15m -> 60m\` | Zero — Priority 2 verifies tx in ~250ms |
| **Revoked Key / Cap Hit** | \`HTTP 401 / 403 / Quota Exceeded\` | Immediate (<150ms) | **\`60m\`** immediate | Zero — Dead key quarantined for 1 hour |
| **Upstream Gateway Hang** | Blackholed TCP / \`504 Gateway Timeout\` | **\`4,500ms\`** cap | \`5m -> 15m -> 60m\` | Bounded — Fails over within 4.5s budget |
| **Wrong Network URL** | \`eth_chainId\` mismatch on \`/admin/rpc/test\` | Immediate (<300ms) | Rejected pre-save | Prevented from entering active pool |

### Tuning \`RPC_ATTEMPT_TIMEOUT_MS\` Within Serverless Execution Limits
Notice why \`RPC_ATTEMPT_TIMEOUT_MS\` is tuned specifically to **\`4,500ms\`** rather than Node's default 30-second socket timeout: on serverless runtimes (such as Vercel Functions with a 15s–30s request ceiling), a 4.5-second per-provider cap guarantees that even in a worst-case double blackhole timeout (Priority 1 hangs 4.5s + Priority 2 hangs 4.5s), Priority 3 still has plenty of headroom to verify the receipt and dispatch the webhook within a single HTTP invocation.`,
    faqs: [
      {
        question: "Does Multi-RPC failover cost double the monthly RPC compute units during normal operation?",
        answer:
          "No! Payvify uses prioritized sequential failover rather than wasteful fan-out broadcasting. When Priority 1 is healthy (99%+ of the time), 100% of verification calls hit Priority 1 alone, and Priority 2 consumes zero compute units until Priority 1 actually fails or enters cooldown.",
      },
      {
        question: "Why does rpc-manager.ts cache resolved candidates in memory for 30 seconds (POOL_CACHE_TTL_MS)?",
        answer:
          "Caching the decrypted, priority-sorted candidate list in globalThis.__payvifyRpcPoolCache for 30 seconds avoids redundant SQLite reads and AES-256-GCM decryptions on high-throughput verification bursts, while calling invalidateRpcPoolCache(chainKey) immediately on any failure or /admin edit ensures instant state transitions.",
      },
      {
        question: "Can I add custom private Erigon, Reth, or Geth archive nodes in /admin?",
        answer:
          "Yes. In /admin -> Multi-RPC Pool, click Add Endpoint, select the chain, set Priority 1, paste your HTTPS JSON-RPC URL (including Basic/Bearer token paths if applicable), and click Test Probe to validate eth_chainId and block latency before enabling it.",
      },
      {
        question: "Are RPC provider URLs ever exposed to the buyer's browser on /pay/[invoice_id]?",
        answer:
          "Never. Server-side receipt verification runs strictly inside Node.js (/api/verify-payment -> chains.ts -> rpc-manager.ts). When a buyer pays via MetaMask or Rabby, their wallet uses its own configured client RPC, and your encrypted server RPC pool validates the settled block receipt independently.",
      },
    ],
    sources: [
      {
        label: "Ethereum JSON-RPC Specification — eth_getTransactionReceipt & eth_blockNumber",
        url: "https://ethereum.github.io/execution-apis/api-documentation/",
      },
      {
        label: "Microsoft Cloud Design Patterns — Circuit Breaker Pattern (Closed, Open, Half-Open)",
        url: "https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker",
      },
      {
        label: "NIST SP 800-38D — Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM)",
        url: "https://csrc.nist.gov/pubs/sp/800/38/d/final",
      },
      {
        label: "AWS Builders' Library — Timeouts, Retries, and Backoff with Jitter",
        url: "https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/",
      },
    ],
    related_links: [
      { label: "Live Network & Multi-RPC Status", href: "/status" },
      { label: "Security & AES-256-GCM Architecture", href: "/security" },
      {
        label: "Guide #18: Preventing Replay & Chain Spoofing",
        href: "/guides/preventing-replay-attacks-chain-spoofing-payment-gateways",
      },
      {
        label: "Guide #20: Cloud Production Hardening",
        href: "/guides/production-hardening-vercel-supabase-cloudflare-web3",
      },
    ],
    author_name: "Payvify Infrastructure Engineering",
    author_role: "Staff Web3 Reliability & RPC Systems Lead",
    reviewer_name: "Payvify Security Engineering",
    reviewer_role: "Principal Cryptography Architect",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t4_03_anti_replay_spoofing",
    slug: "preventing-replay-attacks-chain-spoofing-payment-gateways",
    title:
      "Defending Crypto Gateways Against Transaction Replay Attacks, Chain Spoofing, and Decimal Exploits",
    subtitle:
      "Complete Web3 payment gateway threat model and 7-layer verification pipeline: blocking cross-invoice tx_hash replay, testnet/cross-chain spoofing, counterfeit ERC-20 log injection, reverted receipts, and 6-vs-18 decimal exploits.",
    meta_title:
      "Preventing Crypto Payment Replay Attacks, Chain Spoofing & Token Exploits",
    meta_description:
      "Expert security playbook detailing how Payvify blocks tx_hash replay attacks, cross-chain spoofing, fake ERC-20 Transfer logs, and decimal truncation exploits.",
    difficulty_level: "expert",
    learning_track: "security",
    track_order: 3,
    estimated_minutes: 18,
    prerequisites: [
      "Solid grasp of EVM transaction receipts, ABI event topic encoding, and ERC-20 log structures",
      "Familiarity with PayvifyRouter.sol (Guide #16) and Multi-RPC verification (Guide #17)",
      "Access to src/app/api/verify-payment/route.ts and src/lib/chains.ts",
    ],
    key_takeaways: [
      "A valid on-chain Transfer(from, to, amount) event topic is worthless unless your verifier simultaneously asserts log.address === canonicalTokenAddress on the exact chainId bound to the invoice.",
      "Cross-invoice transaction replay—submitting one real $100 Direct P2P payment hash to settle ten separate $100 orders—must be blocked at BOTH the application layer (TX_REPLAY_REJECTED HTTP 409) and the database schema layer (UNIQUE index on LOWER(tx_hash)).",
      "Cross-chain spoofing—submitting a free Base Sepolia or low-value Polygon tx_hash against a high-value Base Mainnet invoice—is neutralized by querying strictly the RPC pool bound to invoice.network rather than trusting client-supplied chain parameters.",
      "Checking receipt.status === 'success', exact BigInt smallest-unit thresholds, and non-expired invoice status closes reverted-transaction and floating-point rounding exploits completely.",
    ],
    intro_markdown: `Because public EVM blockchains are permissionless, **anyone can broadcast any transaction, deploy a counterfeit ERC-20 token named \`USDC\` in 10 seconds for \$0.01, and POST its \`tx_hash\` to your payment verification endpoint**. Over the past five years, dozens of homegrown crypto checkout scripts have been drained or tricked into shipping free inventory—not because cryptography failed, but because their backend verification skipped one of seven subtle validation invariants.

Payvify's verification pipeline (\`POST /api/verify-payment\` + \`verifyInvoiceOnChain\` in \`src/lib/chains.ts\`) was engineered from an adversarial red-team threat model. Every submitted \`tx_hash\` must survive **seven sequential cryptographic, relational, and on-chain receipt gates** before an invoice can ever transition to \`paid\` or trigger an [HMAC-SHA256 fulfillment webhook](/guides/hmac-sha256-webhook-verification-security-guide).

Study all 6 defense-in-depth engineering steps below to audit your payment verification pipeline against real-world Web3 exploits.`,
    steps: [
      {
        step_number: 1,
        title: "Enforce Strict Input Grammar and Network Binding (MALFORMED_TX_HASH & WRONG_NETWORK)",
        body_markdown: `Never pass unvalidated client strings into RPC calls or SQL queries, and **never** use the client-supplied \`network\` field to decide which blockchain RPC pool to query! An attacker buying a \$2,000 MacBook on a Base Mainnet invoice will try sending \`2,000\` worthless test USDC to your \`0x\` wallet on **Base Sepolia** (remember: your \`0x\` payout address is identical across every EVM chain!) and POSTing \`{ invoice_id, tx_hash, network: "base_sepolia" }\`.

In \`/api/verify-payment/route.ts\`, Payvify enforces strict Zod hex grammar (\`/^0x[0-9a-fA-F]{64}$/\` -> \`MALFORMED_TX_HASH\`), loads the canonical \`invoice\` row from SQLite, rejects any mismatch \`parsed.data.network !== invoice.network\` with HTTP \`400 WRONG_NETWORK\` (logging \`VERIFY_PAYMENT_WRONG_NETWORK\`), and queries **exclusively** \`invoice.network\`'s RPC pool.`,
        verification:
          "Submit a real Base Sepolia transaction hash against a Base Mainnet pending invoice and confirm /api/verify-payment rejects it with HTTP 400 WRONG_NETWORK (or receipt not found on Base Mainnet).",
      },
      {
        step_number: 2,
        title: "Eliminate Cross-Invoice & Same-Invoice Replay (TX_REPLAY_REJECTED & UNIQUE Index)",
        body_markdown: `Suppose a customer legitimately buys a \$50 gift card in \`direct_p2p\` mode, obtaining a valid on-chain \`Transfer(payer, merchantWallet, 50_000_000)\` receipt \`0xabc...\`. Five minutes later, they create a *second* \$50 order and submit \`0xabc...\` again! Without global \`tx_hash\` uniqueness enforcement, a naive stateless RPC check sees a real \$50 transfer to \`merchantWallet\` and fulfills Order #2 for free.

Payvify blocks replay across **three concentric barriers**:
1. **Application Pre-Check (\`HTTP 409 TX_REPLAY_REJECTED\`):** Queries \`SELECT id FROM invoices WHERE LOWER(tx_hash) = LOWER(?) AND id != ?\`, logging a \`critical\` \`VERIFY_PAYMENT_TX_REPLAY_BLOCKED\` security event on any hit.
2. **Idempotency Guard (\`HTTP 409 INVOICE_ALREADY_PAID\`):** Blocks re-triggering side effects on an already settled invoice.
3. **Database Schema Invariant + On-Chain Mapping:** Enforces a SQLite partial \`UNIQUE\` index on \`tx_hash\` (preventing concurrent race-condition double writes) AND \`processedInvoices[invoiceId]\` inside \`PayvifyRouter.sol\`!`,
        verification:
          "Attempt to POST an already-used paid tx_hash against a second pending invoice and confirm HTTP 409 TX_REPLAY_REJECTED + a critical security_logs entry.",
      },
      {
        step_number: 3,
        title: "Verify receipt.status === 'success' to Defeat Reverted Transaction Spoofing",
        body_markdown: `On EVM chains, a transaction that runs out of gas or reverts mid-execution is **still mined into a block** and assigned a permanent \`tx_hash\` and \`TransactionReceipt\`! Naive scripts that check \`tx.to\` and \`tx.input\` calldata (` + "`eth_getTransactionByHash`" + `) without inspecting \`receipt.status\` get tricked by failed transactions that transferred zero tokens.

Always fetch the **mined receipt** via \`eth_getTransactionReceipt\` and assert \`receipt.status === "success"\` (\`0x1\`) before inspecting a single log entry:

\`\`\`ts
const receipt = await rpcClient.getTransactionReceipt({ hash: txHash });
if (!receipt || receipt.status !== "success") {
  return { verified: false, reason: "Transaction reverted on-chain or not yet mined." };
}
\`\`\``,
        verification:
          "Submit a reverted transaction hash (status 0x0) and confirm verifyInvoiceOnChain rejects it immediately with zero log processing.",
      },
      {
        step_number: 4,
        title: "Defeat Counterfeit ERC-20 Log Injection via Canonical Contract Address Pinning",
        body_markdown: `This is the single most common catastrophic bug in custom Web3 checkouts: an attacker deploys a malicious contract \`FakeUSDC\` for \$0.005 on Polygon, mints \`1,000,000 FakeUSDC\`, and calls \`FakeUSDC.transfer(merchantWallet, 100_000_000)\`. In the transaction receipt, \`FakeUSDC\` emits the **exact same \`Transfer(address,address,uint256)\` \`topic[0]\` hash** (\`0xddf252ad...\`), the exact \`merchantWallet\` in \`topic[2]\`, and \`100000000\` in \`data\`!

If your log parser filters receipts only by \`topic[0]\`, \`to\`, and \`value\`, the attacker buys \$100,000 of goods for half a cent! Always pin \`log.address\` strictly to the canonical contract address stored on the server-side invoice:
- **In \`router_split\` mode:** Assert \`log.address.toLowerCase() === invoice.router_address.toLowerCase()\`, decode \`PaymentRouted\`, and assert \`args.token.toLowerCase() === invoice.token_address.toLowerCase()\` AND \`args.invoiceId === invoice.invoice_bytes32\`.
- **In \`direct_p2p\` mode:** Assert \`log.address.toLowerCase() === invoice.token_address.toLowerCase()\`, decode ERC-20 \`Transfer\`, and assert \`args.to.toLowerCase() === invoice.merchant_wallet.toLowerCase()\`.`,
        verification:
          "Inspect verifyInvoiceOnChain in src/lib/chains.ts and confirm log.address is strictly matched against routerAddress / tokenAddress before decoding event topics.",
      },
      {
        step_number: 5,
        title: "Prevent Decimal Confusion & Rounding Exploits With Exact BigInt Unit Thresholds",
        body_markdown: `Never convert on-chain \`uint256\` token units into JavaScript \`Number\` (\`Number(args.value) / 10 ** decimals\`) during verification! Above \`2^53 - 1\` (\`9,007,199,254,740,991\`), 18-decimal tokens (such as \`> 0.009 BNB/ETH\` or \`> 0.009 USDT\` on BNB Smart Chain!) lose integer precision in IEEE-754 doubles—allowing crafted values or rounding artifacts to bypass equality checks.

Compare pure \`bigint\` smallest units exclusively:

\`\`\`ts
const expectedUnits = BigInt(invoice.pay_amount_units);
const actualUnits = BigInt(decodedEvent.totalAmount); // or decodedTransfer.value

if (actualUnits < expectedUnits) {
  return {
    verified: false,
    reason: \`Underpayment detected: expected \${expectedUnits.toString()} units, received \${actualUnits.toString()}.\`,
  };
}
\`\`\``,
        verification:
          "Test BigInt unit verification on an 18-decimal BSC invoice for $25,000.00 (25000000000000000000000n, well above Number.MAX_SAFE_INTEGER) and confirm lossless precision.",
      },
      {
        step_number: 6,
        title: "Lock Open-Amount Invoices and Enforce Atomic Conditional SQL Settlement",
        body_markdown: `Close the final two state-machine race conditions inside \`/api/verify-payment\`:
1. **\`AMOUNT_NOT_LOCKED\` Guard:** Reject verification on any open-amount link where \`allow_open_amount === 1\` (` + "`pay_amount_units === '0'`" + `) so an attacker cannot satisfy \`actualUnits >= 0n\` with a \`0\`-unit transfer before locking a real dollar amount!
2. **Atomic Conditional \`UPDATE\`:** Commit settlement via \`UPDATE invoices SET status = 'paid', tx_hash = ? WHERE id = ? AND status = 'pending'\`, checking \`result.changes === 1\` before dispatching your webhook so two simultaneous verification POSTs can never fire duplicate webhooks.`,
        verification:
          "Attempt POST /api/verify-payment against an unlocked allow_open_amount=1 invoice and confirm HTTP 400 AMOUNT_NOT_LOCKED.",
      },
    ],
    deep_dive_markdown: `## Complete Threat & Mitigation Matrix (\`/api/verify-payment\`)

Every automated QA test in Payvify's security suite maps directly to one row of this defense matrix:

| Threat Scenario | Attacker Technique | Payvify Rejection Code / Layer | Security Severity |
| :--- | :--- | :--- | :---: |
| **Cross-Invoice Tx Replay** | Re-submits settled \`tx_hash\` on a new order | \`409 TX_REPLAY_REJECTED\` + DB \`UNIQUE(tx_hash)\` | Critical |
| **Counterfeit ERC-20 Token** | Deploys fake \`USDC\` emitting \`Transfer\` log | \`log.address === invoice.token_address\` + \`whitelistedTokens\` | Critical |
| **Testnet-to-Mainnet Spoof** | Pays on Base Sepolia for a Base Mainnet order | \`400 WRONG_NETWORK\` + \`invoice.network\` RPC binding | Critical |
| **Zero-Value Open Invoice Bypass** | Verifies \`0\` transfer before locking open amount | \`400 AMOUNT_NOT_LOCKED\` (\`allow_open_amount === 1\`) | High |
| **Reverted Calldata Spoof** | Submits \`tx_hash\` of out-of-gas/reverted call | \`receipt.status === "success"\` check | High |
| **18-Decimal Precision Overflow** | Exploits \`Number\` loss above \`9.007e15\` units | Pure \`BigInt(invoice.pay_amount_units)\` math | High |
| **Double-Webhook Race Condition** | Sends 20 parallel POSTs for same valid \`tx_hash\` | Atomic \`WHERE status = 'pending'\` + \`409 INVOICE_ALREADY_PAID\` | Medium |

### Why \`router_split\` Provides Stronger Binding Than \`direct_p2p\`
While Payvify hardens \`direct_p2p\` using 4-decimal deterministic micro-offsets + \`tx_hash\` uniqueness + recipient/token log pinning, **\`router_split\` (\`PayvifyRouter.sol\`) is cryptographically superior** because \`invoice.invoice_bytes32\` is signed directly inside the buyer's transaction calldata and emitted as \`topic[1]\` of \`PaymentRouted\`. Even if two invoices had the exact same dollar amount to the exact same merchant in the exact same block, \`invoiceBytes32\` binds each transaction to one—and only one—specific invoice on-chain.`,
    faqs: [
      {
        question: "Can an attacker spoof payer_wallet in the POST /api/verify-payment JSON body to bypass AML screening?",
        answer:
          "No! Payvify never trusts the optional client-supplied payer_wallet field over on-chain reality. verifyInvoiceOnChain extracts the true cryptographic sender directly from the verified blockchain receipt (PaymentRouted.payer / receipt.from / Transfer.from) and runs checkAddressAmlRisk against that true on-chain sender address.",
      },
      {
        question: "What prevents two concurrent Direct P2P customers from getting the exact same amount on the same merchant?",
        answer:
          "Payvify's allocateDirectP2pMicroAmount function in db.ts inspects all active pending direct_p2p invoices for the same merchant, network, currency, and base amount, assigning a unique deterministic micro-offset (e.g., 100.0001, 100.0002 USDC) so every concurrent Direct P2P invoice has a distinct on-chain unit fingerprint.",
      },
      {
        question: "Why does Payvify normalize tx_hash and 0x addresses to lowercase before database uniqueness checks?",
        answer:
          "Hexadecimal strings are case-insensitive (0xAbC... and 0xabc... represent the identical 32-byte transaction hash), whereas SQLite TEXT comparisons are case-sensitive by default! Checking LOWER(tx_hash) = LOWER(?) and storing normalized lowercase hashes prevents case-mutation bypasses.",
      },
      {
        question: "Is POST /api/verify-payment protected against brute-force RPC exhaustion attacks?",
        answer:
          "Yes. /api/verify-payment enforces per-IP sliding-window rate limiting (checkRateLimit('verify_payment:' + ip, 60, 60_000)) AND validates Zod hex syntax, invoice existence, network match, and anti-replay in local SQLite in <1ms BEFORE making a single outbound RPC call.",
      },
    ],
    sources: [
      {
        label: "SWC Registry SWC-121 / SWC-117 — Signature & Transaction Replay Protection",
        url: "https://swcregistry.io/",
      },
      {
        label: "Ethereum EIP-155 — Simple Replay Attack Protection Via Chain ID",
        url: "https://eips.ethereum.org/EIPS/eip-155",
      },
      {
        label: "ECMAScript Specification — Number.MAX_SAFE_INTEGER vs. Arbitrary-Precision BigInt",
        url: "https://tc39.es/ecma262/#sec-bigint-objects",
      },
      {
        label: "OWASP Top 10 A04:2021 — Insecure Design & Cryptographic Receipt Verification",
        url: "https://owasp.org/Top10/A04_2021-Insecure_Design/",
      },
    ],
    related_links: [
      { label: "Payvify Security Architecture", href: "/security" },
      {
        label: "Guide #16: PayvifyRouter Smart Contract",
        href: "/guides/payvify-router-atomic-split-smart-contract-architecture",
      },
      {
        label: "Guide #17: Multi-RPC Failover Engine",
        href: "/guides/multi-rpc-failover-circuit-breaker-engineering",
      },
      {
        label: "Guide #19: Real-Time AML Screening",
        href: "/guides/non-custodial-aml-screening-sanctions-compliance-architecture",
      },
    ],
    author_name: "Payvify Security Engineering",
    author_role: "Lead Offensive Security & Protocol Researcher",
    reviewer_name: "Payvify Protocol Engineering",
    reviewer_role: "Principal EVM Systems Architect",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t4_04_aml_screening_compliance",
    slug: "non-custodial-aml-screening-sanctions-compliance-architecture",
    title:
      "Engineering Real-Time AML Address Screening Inside a No-KYC Non-Custodial Payment Interface",
    subtitle:
      "How Payvify combines 60-second No-KYC/No-KYB onboarding with institutional sanctions & exploit wallet hygiene: regulatory foundations, 3-stage address screening, strict vs. flag_only enforcement, and immutable compliance audit trails.",
    meta_title:
      "No-KYC Non-Custodial Crypto Gateway + Real-Time AML Screening Architecture",
    meta_description:
      "Architectural and regulatory guide to combining No-KYC non-custodial crypto routing with automated OFAC sanctions and exploit wallet AML screening.",
    difficulty_level: "expert",
    learning_track: "security",
    track_order: 4,
    estimated_minutes: 16,
    prerequisites: [
      "Understanding of non-custodial vs. custodial settlement models (/compare/non-custodial-vs-custodial)",
      "Super Admin access to /admin -> AML & Sanctions Screening for policy governance",
      "Familiarity with /no-kyc-compliance and Guide #9 on CPA tax-ledger readiness",
    ],
    key_takeaways: [
      "Custodial processors trigger invasive KYC/KYB document collection because they take possession of customer funds; non-custodial routing software never holds keys or funds, eliminating identity-honeypot vaults while still enabling public-address AML hygiene.",
      "Payvify screens public 0x addresses across three deterministic checkpoints: merchant_wallet_save (pre-onboarding), checkout_check, and invoice_verify_payer (on-chain sender extracted directly from the receipt).",
      "Super Admins govern enforcement dynamically between strict mode (returning HTTP 403 AML_ADDRESS_BLOCKED and refusing platform receipts/webhooks) and flag_only mode (tagging metadata.aml_flagged for merchant compliance review).",
      "Every match writes an immutable record to aml_screening_events (risk category: sanctions, exploit, scam, or custom_block) without collecting a single passport scan or utility bill.",
    ],
    intro_markdown: `One of the most misunderstood topics in modern fintech architecture is the relationship between **KYC/KYB identity collection** and **AML on-chain sanctions hygiene**. Many founders assume they face a binary choice: either endure a 3-week custodial KYB document bureaucracy (uploading passports, corporate registries, and bank statements into centralized databases that routinely suffer data breaches), or operate with zero compliance guardrails and risk receiving tainted exploit funds into their corporate treasury.

[Payvify's No-KYC & Real-Time AML Architecture](/no-kyc-compliance) proves that **privacy-first onboarding and institutional treasury hygiene reinforce one another**. Under global regulatory frameworks distinguishing *custodial money transmitters / CASPs* from *unhosted software & blockchain indexing interfaces* (such as FinCEN Guidance \`FIN-2019-G001\` and EU MiCA Recital 83 on pure non-custodial software tools), Payvify never takes custody, control, or unilateral transfer authority over user assets—so merchants onboard in **60 seconds with zero KYC/KYB friction**. Simultaneously, because EVM addresses are public on-chain strings, \`src/lib/aml-screening.ts\` screens payout and payer \`0x\` addresses in \`<1ms\` against OFAC SDN sanctions, protocol bridge exploits, and scam feeds!

Follow the 5 architectural steps below to understand, configure, and govern real-time non-custodial AML screening.`,
    steps: [
      {
        step_number: 1,
        title: "Understand the Non-Custodial Software Boundary (Why Zero KYC != Zero AML Hygiene)",
        body_markdown: `Why do custodial processors demand passports and articles of incorporation? Because when Customer A sends money into a custodial processor's omnibus wallet and the processor later wires fiat or crypto out to Merchant B, the processor **holds and transmits third-party funds**—triggering Money Services Business (MSB) / VASP custody obligations.

In Payvify's architecture:
- **Zero Custody:** Funds flow directly from buyer to merchant on-chain (\`PayvifyRouter.sol\` holds \`\$0.00\` TVL; \`direct_p2p\` transfers peer-to-peer).
- **Zero PII Honeypot:** Payvify stores zero government IDs, zero selfies, zero residential addresses, and encrypts optional recovery emails via \`AES-256-GCM\`.
- **Proactive Treasury Protection:** If a merchant unknowingly accepted funds directly from an OFAC-sanctioned address (such as Lazarus Group or Tornado Cash router pools) and later off-ramped that wallet to Coinbase Prime or Kraken, the merchant's off-ramp exchange could freeze the deposit! Automated public-address screening protects both the platform interface and the merchant's downstream banking rails.`,
        verification:
          "Review /no-kyc-compliance and /privacy to confirm zero identity-document storage alongside transparent public-address AML screening disclosures.",
      },
      {
        step_number: 2,
        title: "Wire the Three Deterministic Screening Checkpoints Across the Lifecycle",
        body_markdown: `Payvify's \`checkAddressAmlRisk\` engine in \`src/lib/aml-screening.ts\` normalizes every \`0x\` address to lowercase 42-character hex and executes an indexed SQLite lookup (\`idx_aml_addresses_addr\`) across three distinct operational contexts:
1. **\`merchant_wallet_save\` (Registration & Store Wallet Updates):** Screens default and per-chain \`0x\` payout addresses on \`POST /api/auth/register\` and \`POST /api/merchant/stores\`, rejecting sanctioned destination wallets with HTTP \`403\` before a store can ever mint invoices.
2. **\`checkout_check\` (Pre-Broadcast Wallet Screening):** Screens connected buyer wallets before transaction signing so sanctioned addresses are blocked at the UI gate prior to spending gas.
3. **\`invoice_verify_payer\` (Cryptographic Receipt Sender Check):** Inside \`POST /api/verify-payment\`, extracts the **true on-chain sender** (\`verification.payerWallet\`) from the mined blockchain receipt and screens it against \`aml_screened_addresses\` scoped to \`chain_scope IN ('all', invoice.network)\`.`,
        verification:
          "Attempt to register or update a store wallet using a seeded OFAC test address from aml_screened_addresses and confirm immediate HTTP 403 rejection.",
      },
      {
        step_number: 3,
        title: "Configure Enforcement Policy Modes: strict vs. flag_only",
        body_markdown: `Different enterprise deployments require different operational responses when an incoming on-chain transaction originates from a watchlist address—especially because in \`direct_p2p\` mode on a public blockchain, nobody can stop an external wallet from broadcasting a raw ERC-20 \`transfer\` to a public \`0x\` address! Payvify provides two explicit modes in \`/admin\` -> **AML & Sanctions Screening**:

\`\`\`ts
export type AmlEnforcementMode = "strict" | "flag_only" | "disabled";

// 1. strict mode (Default):
// Refuses platform verification (HTTP 403 AML_ADDRESS_BLOCKED), does NOT mark the invoice paid,
// and does NOT dispatch fulfillment webhooks—preventing automated delivery to sanctioned actors.

// 2. flag_only mode:
// Verifies the on-chain receipt and calls appendAmlFlagToInvoiceMetadata(), attaching:
// { aml_flagged: true, aml_risk_category: "sanctions", aml_flagged_address: "0x...", aml_screened_at: "..." }
// so the merchant's webhook handler (Guides #11-#12) routes the order to manual compliance hold.
\`\`\``,
        verification:
          "Toggle between strict and flag_only in /admin -> AML & Sanctions Screening and confirm admin_audit_logs records the exact policy transition.",
      },
      {
        step_number: 4,
        title: "Curate Multi-Source Watchlists (sanctions, exploit, scam, custom_block)",
        body_markdown: `Inside \`aml_screened_addresses\`, each entry classifies risk across four structured categories with chain scoping (\`all\`, \`base\`, \`polygon\`, \`arbitrum\`, \`bsc\`):
- **\`sanctions\`:** Official OFAC SDN digital currency addresses, EU/UK consolidated financial sanctions designations, and sanctioned mixer contracts.
- **\`exploit\`:** Bridge drainer, DeFi flash-loan exploit, and protocol hack treasury addresses published by security incident responders.
- **\`scam\`:** Known wallet-drainer kits, pig-butchering collection hubs, and address-poisoning clusters.
- **\`custom_block\`:** Merchant- or platform-specific abusive addresses added manually via \`/admin\`.

For high-volume mainnet deployments, schedule a daily background sync script that fetches the official US Treasury OFAC SDN XML/JSON \`Digital Currency Address - ETH\` entries and upserts them idempotently into \`aml_screened_addresses\` (\`INSERT OR IGNORE\`).`,
        verification:
          "Open /admin -> AML & Sanctions Screening, add a custom test 0x blocklist entry, verify it appears in active rules, and remove or toggle it cleanly.",
      },
      {
        step_number: 5,
        title: "Maintain Immutable Screening Event Logs and Clean Merchant Tax Exports",
        body_markdown: `Whenever \`checkAddressAmlRisk\` matches an active rule, it writes an append-only event into \`aml_screening_events\` recording \`id\`, \`address\`, \`context\` (\`merchant_wallet_save\` | \`invoice_verify_payer\` | \`checkout_check\`), \`invoice_id\`, \`action_taken\` (\`blocked\` | \`flagged\`), \`risk_category\`, and UTC \`created_at\`. Combined with [Guide #9's CSV Accounting Ledger](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness), merchants can demonstrate both complete revenue transparency and active sanctions screening to corporate banks, CPAs, and institutional off-ramps.`,
        verification:
          "Inspect Recent Screening Events in /admin -> AML & Sanctions Screening to confirm blocked/flagged hits log timestamp, context, and risk_category with zero customer PII.",
      },
    ],
    deep_dive_markdown: `## Regulatory & Technical Comparison: Custodial KYC Gateways vs. Unscreened Scripts vs. Payvify

Architecting compliance at the public-address layer achieves the sweet spot of privacy, speed, and institutional bankability.

| Dimension | Legacy Custodial Crypto Gateway | Raw Unscreened Wallet Script | Payvify Non-Custodial + AML Engine |
| :--- | :--- | :--- | :--- |
| **Merchant Signup Time** | 3–14 business days (KYB queue) | Instant (manual code) | **60 seconds** (No-KYC / No-KYB) |
| **Customer Checkout Friction** | Forced ID selfie / account login | Raw address copy-paste | **1-Click Wallet / QR** (Zero buyer KYC) |
| **PII Data Breach Liability** | Severe (passports, SSNs, home addresses) | None | **Zero ID vaults**; AES-256-GCM secrets |
| **Fund Freeze / Custody Risk** | High — processor holds rolling balance | Zero | **Zero** — instant {{net_percent}} wallet settlement |
| **OFAC / Exploit Taint Protection** | Proprietary black-box freezes | **None** — off-ramp freeze risk! | **Real-time \`<1ms\`** \`strict\` / \`flag_only\` screening |
| **Audit & Tax Readiness** | Proprietary CSV export | Manual block explorer scraping | **1-Click CPA CSV** + \`aml_screening_events\` |

### Integrating External On-Chain KYT Oracles (Chainalysis / TRM Labs Free Sanctions API)
Payvify's local SQLite \`aml_screened_addresses\` engine operates 100% offline with sub-millisecond latency and zero external API dependency. Enterprise operators scaling past \$5M/month in volume can optionally augment \`checkAddressAmlRisk\` with a cached 24-hour call to the free **Chainalysis Sanctions Screening API** or **TRM Labs Sanctions API**—caching clean lookups locally in SQLite so checkout latency stays instantaneous while multi-hop sanctions designations sync automatically.`,
    faqs: [
      {
        question: "Does Payvify ever ask merchants or buyers to upload passports, driver's licenses, or utility bills?",
        answer:
          "No. Because Payvify is strictly non-custodial orchestration software that never holds, pools, or transmits customer funds, neither merchants nor buyers upload identity documents. AML screening operates purely on public 42-character hexadecimal 0x blockchain addresses.",
      },
      {
        question: "If strict mode blocks a sanctioned payer on /api/verify-payment, what happens on-chain?",
        answer:
          "On a public blockchain, if a sanctioned actor already broadcast an unprompted Direct P2P transfer to a public address, Payvify refuses to verify the invoice (returning HTTP 403 AML_ADDRESS_BLOCKED), refuses to mark the order paid, withholds webhook fulfillment so zero goods or licenses are delivered, and logs the hit in aml_screening_events so legal/compliance teams can handle quarantine reporting properly.",
      },
      {
        question: "Why would an enterprise merchant choose flag_only mode instead of strict mode?",
        answer:
          "B2B merchants selling custom consulting or enterprise software contracts sometimes prefer flag_only so that if a false-positive heuristic scam/custom list triggers on a legitimate client wallet, the payment receipt and metadata.aml_flagged=true webhook are recorded into their back-office queue for human compliance sign-off rather than hard-dropping the HTTP verification response.",
      },
      {
        question: "How fast is SQLite AML address screening during live checkout verification?",
        answer:
          "Because aml_screened_addresses is indexed on (address, is_active) inside local WAL-mode SQLite, checkAddressAmlRisk completes in roughly 0.05 to 0.20 milliseconds—adding zero perceptible latency to checkout or registration.",
      },
    ],
    sources: [
      {
        label: "U.S. FinCEN Guidance FIN-2019-G001 — Unhosted Wallets & Non-Custodial Software Providers",
        url: "https://www.fincen.gov/resources/statutes-regulations/guidance/application-fincens-regulations-certain-business-models",
      },
      {
        label: "U.S. Treasury OFAC — Sanctions Compliance Guidance for the Virtual Currency Industry",
        url: "https://ofac.treasury.gov/media/913571/download?inline",
      },
      {
        label: "European Union Regulation (EU) 2023/1114 (MiCA) — Recital 83 Non-Custodial Hardware/Software Tools",
        url: "https://eur-lex.europa.eu/eli/reg/2023/1114/oj",
      },
      {
        label: "FATF Updated Guidance for a Risk-Based Approach to Virtual Assets and VASPs",
        url: "https://www.fatf-gafi.org/en/publications/Fatfrecommendations/Guidance-rba-virtual-assets-2021.html",
      },
    ],
    related_links: [
      { label: "No-KYC & AML Compliance Pillar", href: "/no-kyc-compliance" },
      { label: "GDPR Privacy Policy", href: "/privacy" },
      {
        label: "Guide #9: Crypto Bookkeeping & Tax CSVs",
        href: "/guides/crypto-bookkeeping-csv-ledgers-tax-readiness",
      },
      {
        label: "Guide #20: Production Cloud Hardening",
        href: "/guides/production-hardening-vercel-supabase-cloudflare-web3",
      },
    ],
    author_name: "Payvify Compliance & Security Architecture",
    author_role: "Principal Fintech Regulatory & AML Systems Architect",
    reviewer_name: "Payvify Security Engineering",
    reviewer_role: "Chief Information Security Reviewer",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t4_05_production_hardening",
    slug: "production-hardening-vercel-supabase-cloudflare-web3",
    title:
      "Production Hardening Guide: Deploying a Crypto Payment Gateway on Vercel, Supabase, and Cloudflare",
    subtitle:
      "The complete production launch checklist for Web3 payment infrastructure: AES-256-GCM master key isolation, Cold/Mobile Treasury vs. PC Deployer wallet air-gaps, Cloudflare Full (Strict) TLS + WAF rules, HTTP security headers, and encrypted backups.",
    meta_title:
      "Production Hardening Guide: Vercel, Supabase & Cloudflare for Web3 Gateways",
    meta_description:
      "End-to-end DevSecOps production checklist for hardening a non-custodial crypto payment gateway across Cloudflare WAF, Vercel/VPS, PostgreSQL/SQLite, and wallets.",
    difficulty_level: "expert",
    learning_track: "security",
    track_order: 5,
    estimated_minutes: 19,
    prerequisites: [
      "Completed Guides #16-#19 covering PayvifyRouter, Multi-RPC, Anti-Replay, and AML architecture",
      "Domain DNS managed via Cloudflare (Pro or Free tier) with HTTPS origin certificates",
      "A dedicated hardware wallet or isolated mobile vault for Treasury/Merchant payouts (separate from development machines)",
    ],
    key_takeaways: [
      "Enforce strict operational separation between your Treasury Wallet (cold hardware signer or isolated mobile Secure Enclave that never touches your development PC) and your ephemeral PC Deployer Wallet (funded with ~$5 gas solely to deploy PayvifyRouter.sol).",
      "Generate high-entropy 256-bit cryptographic secrets via openssl rand -hex 32 for JWT_SECRET, ENCRYPTION_MASTER_KEY (AES-256-GCM), and ADMIN_UNLOCK_PIN—never reusing staging keys in production.",
      "Configure Cloudflare SSL/TLS to Full (Strict) with HSTS preload, rate-limit /api/auth/* and /api/verify-payment at the edge, and create an explicit WAF Skip rule for inbound webhook routes so Bot Fight Mode never blocks server-to-server callbacks.",
      "Run automated encrypted database backups, enforce HttpOnly + Secure + SameSite=Lax cookies, and execute a 6-point mainnet smoke test ($1.00 USDC on Base) before announcing live availability.",
    ],
    intro_markdown: `Writing audited smart contracts and constant-time backend code is only half of production security—**real-world fintech reliability is won or lost in DevSecOps operational discipline**. An otherwise flawless Web3 gateway can still be compromised if an engineer deploys \`PayvifyRouter.sol\` using the same hot wallet that collects \$250,000 in treasury fees, sets Cloudflare SSL to \`Flexible\` (sending origin headers in cleartext), leaves \`ENCRYPTION_MASTER_KEY\` at a weak default, or accidentally blocks legitimate \`Payvify-Webhook-Dispatcher/1.0\` callbacks behind an aggressive JavaScript CAPTCHA rule.

Whether you deploy Payvify on a **self-hosted Linux VPS** (with NVMe WAL-mode SQLite + Nginx/Caddy behind Cloudflare) or adapt your storefront/gateway stack across **Vercel + Supabase (PostgreSQL RLS) + Cloudflare Edge**, the 6 production hardening phases below establish an institutional security posture from key ceremonies to post-deploy smoke verification.`,
    steps: [
      {
        step_number: 1,
        title: "Air-Gap Your Treasury / Payout Wallet From Your PC Smart Contract Deployer Wallet",
        body_markdown: `Developer laptops run \`npm install\`, browser extensions, Docker images, and IDE plugins—making a development PC the highest-exposure environment in your company. Enforce a **mandatory two-wallet air-gap** before touching mainnet:
1. **Treasury & Merchant Payout Wallet (Cold Hardware or Isolated Mobile Vault):** Generate this \`0x\` address on a dedicated hardware wallet (Trezor Safe 3 / Ledger) or a dedicated iOS/Android phone whose 12/24-word seed phrase has **never** been typed onto your PC. Paste **only** its public \`0x\` address into \`treasuryWallet\` / \`/admin\` / \`/dashboard\`.
2. **Ephemeral PC Deployer Wallet:** Generate a throwaway \`0x\` keypair on your workstation funded with \$5–\$10 of L2 ETH/POL/BNB strictly to compile and deploy \`PayvifyRouter.sol\` (passing your Cold/Mobile Treasury \`0x\` address as \`_initialTreasury\`). Immediately after deployment, call \`router.transferOwnership(coldMultisigAddress)\` and wipe the deployer private key!`,
        verification:
          "Call router.owner() and router.treasuryWallet() on BaseScan/Arbiscan and confirm both point to your offline hardware/Safe multisig address rather than the PC deployer EOA.",
      },
      {
        step_number: 2,
        title: "Provision Cryptographic Environment Secrets (256-Bit Entropy & AES-256-GCM)",
        body_markdown: `Payvify encrypts sensitive operational fields at rest—including \`rpc_endpoints.encrypted_url\`, \`merchants.webhook_secret_encrypted\`, \`users.email_encrypted\`, and \`users.personal_key_encrypted\`—using **256-bit \`AES-256-GCM\`** authenticated encryption, and signs session tokens (\`payvify_session\`) with HS256 \`jose\` JWTs.

Mint fresh, cryptographically independent production secrets using OpenSSL (never copying development \`.env.local\` values):

\`\`\`bash
# Generate distinct 256-bit (64-hex-char) production secrets
openssl rand -hex 32  # -> JWT_SECRET
openssl rand -hex 32  # -> ENCRYPTION_MASTER_KEY
openssl rand -hex 24  # -> Strong Super Admin Master Password

# Production Environment Configuration (Vercel Encrypted Secrets or 0600 systemd env)
NODE_ENV="production"
NEXT_PUBLIC_APP_URL="https://payvify.io"
NEXT_PUBLIC_ENABLE_TESTNET="false"
JWT_SECRET="<64-char-random-hex>"
ENCRYPTION_MASTER_KEY="<64-char-random-hex>"
RESEND_API_KEY="re_live_..."
CONTACT_FROM_EMAIL="Payvify Desk <support@payvify.io>"
\`\`\`

Store \`ENCRYPTION_MASTER_KEY\` inside an encrypted offline password vault (1Password / Bitwarden Secrets Manager) as well as your host's secret store—losing \`ENCRYPTION_MASTER_KEY\` renders existing \`AES-256-GCM\` ciphertexts unrecoverable during disaster recovery.`,
        verification:
          "Confirm .env* and ./data/*.db* are listed in .gitignore and git log -p -S 'ENCRYPTION_MASTER_KEY' shows zero committed secret literals.",
      },
      {
        step_number: 3,
        title: "Harden Cloudflare Edge: Full (Strict) TLS, HSTS Preload & WAF Rate-Limit Rules",
        body_markdown: `Place Cloudflare DNS + Reverse Proxy in front of your production domain (\`payvify.io\` and your merchant storefront domain) with these four exact edge settings:
1. **SSL/TLS Mode -> \`Full (Strict)\`:** Never use \`Flexible\` (which downgrades Cloudflare-to-Origin traffic to unencrypted HTTP and causes infinite HTTPS redirect loops on Vercel/Caddy). Enable **Minimum TLS Version 1.2** and **TLS 1.3**.
2. **HSTS (HTTP Strict Transport Security):** Enable \`Strict-Transport-Security: max-age=63072000; includeSubDomains; preload\` and \`X-Content-Type-Options: nosniff\`.
3. **Edge Rate Limiting Rules:** Add Cloudflare WAF rate limits complementing Payvify's internal SQLite rate limiter:
   - \`URI Path starts with "/api/auth/"\` -> Max \`15 requests / 1 min\` per IP (\`Block\` 10 min).
   - \`URI Path equals "/api/verify-payment"\` -> Max \`60 requests / 1 min\` per IP.
   - \`URI Path equals "/api/contact"\` -> Max \`5 requests / 10 min\` per IP.
4. **Webhook WAF Exemption (Critical):** On your merchant storefront's Cloudflare zone, create a targeted WAF **Skip (Super Bot Fight Mode / JS Challenge)** rule scoped strictly to \`URI Path equals "/api/webhooks/payvify" AND Request Method equals "POST" AND User-Agent eq "Payvify-Webhook-Dispatcher/1.0"\`—relying on your cryptographic \`X-Payvify-Signature\` HMAC check (Guide #12) rather than browser CAPTCHAs that break server-to-server webhooks!`,
        verification:
          "Run curl -I https://your-domain.com and verify HTTP/2 200, strict-transport-security header presence, and zero CAPTCHA HTML on POST /api/webhooks/payvify.",
      },
      {
        step_number: 4,
        title: "Lock Down HTTP Security Headers, Cookie Flags, and Database Access",
        body_markdown: `Harden both the application response headers and persistence layer:
- **Session Cookie Hygiene:** Verify \`payvify_session\` sets \`HttpOnly; Secure; SameSite=Lax; Path=/\` in \`NODE_ENV=production\` so XSS vectors can never read session tokens via \`document.cookie\`, while \`NEXT_LOCALE\` remains clean for 5-language SSR switching.
- **Clickjacking & Framing Defense:** Set \`X-Frame-Options: DENY\` and \`Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'\` on \`/login\`, \`/register\`, \`/dashboard\`, \`/admin\`, and \`/pay/[invoice_id]\` so attackers cannot overlay invisible iframes over wallet-lock 2FA or checkout buttons.
- **Database Isolation (VPS SQLite vs. Supabase PostgreSQL):**
  - *Self-Hosted VPS (SQLite WAL):* Mount \`./data/payvify.db\` on local NVMe storage with directory permissions \`chmod 700 ./data\`, never inside \`public/\` or network NFS shares.
  - *Vercel + Supabase PostgreSQL:* Connect strictly via Supavisor Transaction Pooler (\`port 6543\`, \`?pgbouncer=true\`) from server-only modules, enable Row-Level Security (\`ALTER TABLE ... ENABLE ROW LEVEL SECURITY\`) with zero public \`anon\` policies on \`merchants\`, \`invoices\`, or \`rpc_endpoints\`, and access tables exclusively via server-side service credentials.`,
        verification:
          "Inspect DevTools -> Application -> Cookies on production HTTPS login to confirm HttpOnly=true and Secure=true on payvify_session.",
      },
      {
        step_number: 5,
        title: "Automate Encrypted Point-in-Time Database Backups and WAL Checkpoints",
        body_markdown: `Never copy a live SQLite database with raw \`cp payvify.db backup.db\` while \`payvify.db-wal\` has uncommitted frames—that produces a torn snapshot! Instead, use Payvify's built-in Super Admin **Database Snapshot Backup** API (\`/api/admin/backup\` via SQLite's online \`.backup()\` / \`VACUUM INTO\` engine) or Supabase Point-in-Time Recovery (PITR), encrypt the snapshot with \`age\` or \`gpg --symmetric --cipher-algo AES256\`, and ship daily off-site copies to an immutable object bucket (Cloudflare R2 / AWS S3 Object Lock) with 30-day retention.`,
        verification:
          "Trigger a snapshot backup from /admin -> System & Backups, restore it into a clean local scratch directory, and verify SELECT COUNT(*) FROM invoices, merchants, guides succeeds with PRAGMA integrity_check = 'ok'.",
      },
      {
        step_number: 6,
        title: "Execute the 6-Point Mainnet Smoke Test ($1.00 Live USDC on Base)",
        body_markdown: `Before routing real customer traffic, run this exact 6-point production verification ritual:
1. Verify \`/sitemap.xml\`, \`/robots.txt\`, \`/llms.txt\`, and \`/status\` return HTTP \`200\` with canonical \`https://\` production URLs.
2. Probe all 4 mainnet chains in \`/admin\` -> **Multi-RPC Pool** and confirm \`healthy\` green status + sub-400ms latency.
3. Enable 2FA Wallet-Lock OTP on your merchant & Super Admin accounts and test updating a payout wallet.
4. Create a **\$1.00 USDC** live invoice on **Base Mainnet** (\`settlement_mode: "auto"\`).
5. Pay from an independent buyer wallet and confirm atomic **\${{net_units:1}} USDC** arrival in your Cold/Mobile Merchant Wallet + **\${{fee_units:1}} USDC** in your Cold/Mobile Treasury Wallet within 2 seconds.
6. Confirm HTTP \`200\` HMAC webhook delivery, clean CSV tax export, and zero browser console errors.`,
        verification:
          "Confirm BaseScan shows the live PaymentRouted event splitting ${{net_units:1}} / ${{fee_units:1}} atomically and your /dashboard Quick Start badge turns green.",
      },
    ],
    deep_dive_markdown: `## Production Deployment Topology Matrix: VPS (SQLite WAL) vs. Serverless (Vercel + Supabase)

Both topologies work seamlessly when matched to their storage and connection models:

| Infrastructure Layer | Self-Hosted Dedicated VPS (Carbon Native) | Cloud Serverless (Vercel + Supabase + Cloudflare) |
| :--- | :--- | :--- |
| **Compute Runtime** | Node.js 22 LTS (\`pm2\` / \`systemd\` behind Caddy/Nginx) | Vercel Functions (Node.js runtime, regional pinning) |
| **Database Engine** | Local NVMe \`better-sqlite3\` (\`PRAGMA journal_mode=WAL\`) | Supabase PostgreSQL 16 + Supavisor Pooler (\`:6543\`) |
| **Read/Write Latency** | **\`0.05ms – 0.3ms\`** (in-process zero-network SQL) | \`2ms – 8ms\` (co-located \`iad1\` / \`fra1\` region) |
| **Edge TLS & DDoS** | Cloudflare Proxy -> Origin Authenticated Pulls | Cloudflare Proxy (\`Full Strict\`) -> Vercel Edge |
| **Backup Strategy** | Online \`VACUUM INTO\` + \`AES-256\` -> Cloudflare R2 | Supabase PITR (WAL archiving) + logical pg_dump |
| **Monthly Infra Cost** | **\$6 – \$12 / mo** flat (Hetzner / DigitalOcean) | \$0 – \$45 / mo (scales with function invocations) |

### Post-Incident Emergency Runbook (Pause, Rotate, Recover)
Every enterprise fintech platform documents its break-glass procedures *before* an incident ever occurs:
1. **Maintenance Pause (\`/admin\` -> System):** Toggling \`maintenance_mode = true\` immediately pauses new invoice creation with a clean status message while allowing already in-flight \`pending\` invoices to finish verifying cleanly.
2. **RPC Vendor Outage:** Handled automatically in \`<4.5s\` by \`rpc-manager.ts\`; operators can also disable a degraded vendor in 1 click inside \`/admin\` -> **Multi-RPC Pool**.
3. **Store Key Compromise:** Rotate the affected store's \`pvf_live_\` / \`whsec_\` credentials in \`/dashboard\` while 2FA Wallet-Lock prevents an attacker who stole an API key from ever altering your \`0x\` payout wallet!`,
    faqs: [
      {
        question: "Why must Cloudflare SSL/TLS be set to Full (Strict) instead of Flexible on Vercel or Caddy?",
        answer:
          "In Flexible mode, Cloudflare connects to your origin server over port 80 (HTTP), while Vercel and Caddy automatically redirect HTTP to HTTPS (308 Permanent Redirect)—causing an infinite ERR_TOO_MANY_REDIRECTS loop that takes down both your storefront and webhook endpoints! Full (Strict) encrypts and authenticates the entire path end-to-end.",
      },
      {
        question: "Why did Cloudflare Bot Fight Mode block my incoming Payvify webhooks with HTTP 403?",
        answer:
          "Cloudflare's Consumer Bot Fight Mode injects a JavaScript/Turnstile challenge when automated non-browser User-Agents POST to dynamic endpoints. Creating a targeted WAF Skip rule for POST /api/webhooks/payvify (while enforcing strict RFC 2104 X-Payvify-Signature HMAC verification in your code) restores 100% reliable webhook delivery.",
      },
      {
        question: "Should I leave NEXT_PUBLIC_ENABLE_TESTNET='true' or 'false' in production?",
        answer:
          "Set NEXT_PUBLIC_ENABLE_TESTNET='false' on your public production commerce deployment if you want checkout dropdowns restricted strictly to real-value mainnets (Base, Polygon, Arbitrum, BNB Smart Chain), or keep a dedicated sandbox subdomain (sandbox.payvify.io) with Base Sepolia enabled for developer integration testing.",
      },
      {
        question: "Can an attacker who steals my Vercel/server environment variables steal past crypto payments?",
        answer:
          "No! Because Payvify is 100% non-custodial and your Cold/Mobile Payout Wallet private keys never exist on the server, every past customer payment is already safely settled inside your hardware or mobile wallet on-chain. Rotating server secrets and verifying payout addresses restores clean operation immediately.",
      },
      {
        question: "How often should we rotate ADMIN_UNLOCK_PIN and review admin_audit_logs?",
        answer:
          "Review /admin -> Audit & Security Logs weekly (verifying ADMIN_LOGIN, UPDATE_PLATFORM_SETTINGS, RPC edits, and AML updates) and rotate Super Admin credentials quarterly or immediately upon any engineering offboarding event.",
      },
    ],
    sources: [
      {
        label: "Cloudflare Reference Architecture — Full (Strict) Origin TLS, WAF & Webhook Security",
        url: "https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/",
      },
      {
        label: "OWASP Application Security Verification Standard (ASVS v4.0.3) — L2/L3 Fintech Controls",
        url: "https://owasp.org/www-project-application-security-verification-standard/",
      },
      {
        label: "MDN Web Security — HTTP Strict-Transport-Security (HSTS) & Content-Security-Policy",
        url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security",
      },
      {
        label: "SQLite Official Documentation — Write-Ahead Logging (WAL) & Online Backup API",
        url: "https://www.sqlite.org/wal.html",
      },
    ],
    related_links: [
      { label: "Payvify Security Architecture", href: "/security" },
      { label: "Live Multi-RPC Network Status", href: "/status" },
      {
        label: "Guide #5: Merchant Wallet Anti-Phishing",
        href: "/guides/treasury-wallet-security-anti-phishing-handbook",
      },
      {
        label: "Operational Guides Learning Hub",
        href: "/guides",
      },
    ],
    author_name: "Payvify Security & Infrastructure Engineering",
    author_role: "Principal DevSecOps & Cloud Security Architect",
    reviewer_name: "Payvify Protocol Engineering",
    reviewer_role: "Chief Systems & Smart Contract Auditor",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
];
