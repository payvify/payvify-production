import type { SeedBlogArticle } from "./seed-articles-part1";

export const SEED_ARTICLES_PART_2: SeedBlogArticle[] = [
  {
    id: "blog_04_woocommerce_hmac_webhooks",
    title:
      "How to Integrate No-KYC Stablecoin Payments into WooCommerce Using Webhooks and HMAC Signatures",
    slug: "integrate-no-kyc-stablecoin-payments-woocommerce-webhooks-hmac",
    meta_title:
      "Integrate Stablecoin Payments in WooCommerce via HMAC Webhooks",
    meta_description:
      "Step-by-step developer tutorial on integrating non-custodial USDC and USDT payments into WordPress WooCommerce using REST APIs and HMAC-SHA256 webhooks.",
    focus_keyword: "WooCommerce stablecoin payment gateway webhook",
    category: "Developer Tutorials",
    author_name: "Devon Lindqvist",
    author_role: "Senior Protocol Integration Engineer at Payvify",
    reviewer_name: "Elena Rostova, Lead Smart Contract Auditor",
    reading_time: 12,
    published_at: "2026-11-05T10:00:00.000Z",
    faq_json: JSON.stringify([
      {
        question: "Why is HMAC-SHA256 signature verification mandatory on WooCommerce webhook endpoints?",
        answer:
          "Because WordPress WC-API callback URLs are publicly reachable over HTTP/HTTPS, any attacker who guesses the endpoint could POST a fake paid JSON payload to mark unpaid orders complete. Verifying X-Payvify-Signature with hash_equals() proves cryptographically that the payload originated from Payvify.",
      },
      {
        question: "Does the Payvify WooCommerce plugin store customer wallet keys in WordPress?",
        answer:
          "Never. WordPress only stores the Merchant API Key, Webhook Secret, and Payvify invoice ID order meta. Customers complete payment on the isolated Payvify checkout page using their own Web3 or mobile wallet.",
      },
      {
        question: "What happens if my WordPress server temporarily times out during a webhook callback?",
        answer:
          "Payvify logs every HTTP status code and response body in webhook_logs. Merchants can inspect failed deliveries in /dashboard and click Resend Webhook to replay the signed event idempotently once WordPress is back online.",
      },
      {
        question: "Can WooCommerce stores accept both credit cards and Payvify stablecoins side by side?",
        answer:
          "Yes. Payvify registers as a standard WC_Payment_Gateway class alongside existing payment methods, allowing privacy-conscious or international customers to choose instant USDC/USDT checkout without affecting other gateways.",
      },
    ]),
    content: `## Bringing Self-Custodial USDC and USDT Checkout to WordPress Commerce

WordPress and WooCommerce power more than a third of independent online stores globally, from software license vendors and digital publishing businesses to specialized hardware retailers. Yet WooCommerce merchants are disproportionately affected by payment processor de-risking, cross-border card declines, and 4%–6% international FX fees.

Integrating a **no-KYC, non-custodial stablecoin gateway** into WooCommerce lets any store accept **USDC and USDT** across Base, Polygon, Arbitrum One, and BNB Smart Chain in under ten minutes—settling revenue straight into the merchant's own wallet with zero rolling reserves. However, connecting an asynchronous blockchain checkout to a synchronous PHP e-commerce cart requires rigorous **webhook engineering and HMAC cryptographic verification**.

In this guide, we walk through an end-to-end architecture modelled on the official ` + "`payvify-woocommerce.php`" + ` plugin (available for instant download at ` + "`/docs/woocommerce`" + `) and show how to secure order fulfillment against payload spoofing, replay attacks, and race conditions.

## Architectural Flow Between WooCommerce and Payvify

Unlike credit card gateways that block the PHP request thread waiting for synchronous card authorization, blockchain payments follow an **asynchronous redirect-and-callback lifecycle**:

1. **Order Initialization (` + "`process_payment`" + `):** When the shopper clicks *Place Order* in WooCommerce, the store's server sets the WooCommerce order status to ` + "`pending`" + ` (or ` + "`on-hold`" + `) and sends a server-to-server ` + "`POST /api/v1/invoices`" + ` request to Payvify authenticated with ` + "`X-Payvify-Key: pvf_live_...`" + `.
2. **Hosted Checkout Redirect:** Payvify returns a unique ` + "`invoice_id`" + ` and ` + "`payment_url`" + ` (` + "`http://localhost:3000/pay/inv_...`" + ` locally or ` + "`https://payvify.io/pay/inv_...`" + ` in production). WooCommerce saves ` + "`_payvify_invoice_id`" + ` in order metadata, clears the shopping cart, and redirects the shopper to ` + "`payment_url`" + `.
3. **On-Chain Settlement:** The shopper pays exact USDC or USDT via ` + "`PayvifyRouter.sol`" + ` or Direct P2P QR transfer. Payvify's ` + "`viem`" + ` RPC engine verifies block confirmations on-chain.
4. **Signed Webhook Callback (` + "`WC-API`" + `):** Immediately upon reaching confirmation finality, Payvify sends an HTTP ` + "`POST`" + ` request containing the canonical JSON event and an ` + "`X-Payvify-Signature`" + ` header to ` + "`https://yourstore.com/?wc-api=wc_payvify_gateway`" + `.
5. **Cryptographic Verification & Order Completion:** The WooCommerce callback listener validates the HMAC-SHA256 signature over the raw request stream, verifies exact invoice/order linkage, records the blockchain transaction hash (` + "`tx_hash`" + `) in WooCommerce order notes, and invokes ` + "`$order->payment_complete($tx_hash)`" + `.

## Creating the Invoice Securely From PHP

Never expose your ` + "`pvf_live_...`" + ` Merchant API Key in client-side JavaScript. Invoice creation always executes server-side inside ` + "`WC_Gateway_Payvify::process_payment($order_id)`" + ` using WordPress's native ` + "`wp_remote_post`" + ` HTTP client:

` + "```php" + `
$payload = array(
    'amount'       => (float) $order->get_total(),
    'currency'     => $this->default_currency, // 'USDC' or 'USDT'
    'network'      => $this->default_network,  // 'base', 'polygon', 'arbitrum', 'bsc'
    'order_id'     => (string) $order->get_id(),
    'callback_url' => WC()->api_request_url( 'wc_payvify_gateway' ),
    'success_url'  => $this->get_return_url( $order ),
    'metadata'     => array(
        'wc_order_key' => $order->get_order_key(),
        'store_name'   => get_bloginfo( 'name' ),
    ),
);

$response = wp_remote_post( rtrim( $this->api_base_url, '/' ) . '/api/v1/invoices', array(
    'timeout' => 20,
    'headers' => array(
        'Content-Type'  => 'application/json',
        'X-Payvify-Key' => $this->api_key,
    ),
    'body'    => wp_json_encode( $payload ),
) );
` + "```" + `

Notice two subtle defensive details in the payload above:
- We include ` + "`wc_order_key`" + ` inside ` + "`metadata`" + `. When Payvify echoes ` + "`metadata`" + ` back inside the signed webhook, our PHP handler cross-checks both the numeric ` + "`order_id`" + ` and WooCommerce's random ` + "`wc_order_key`" + ` so cross-environment staging/production order ID collisions can never mark the wrong order paid.
- We store the returned ` + "`invoice_id`" + ` on the order via ` + "`$order->update_meta_data('_payvify_invoice_id', $data['invoice_id'])`" + ` before redirecting the user.

## Implementing Bulletproof HMAC-SHA256 Verification in PHP

The most dangerous vulnerability in custom e-commerce payment plugins is trusting unauthenticated webhook JSON or comparing signatures with PHP's loose ` + "`==`" + ` operator. An attacker scanning WordPress sites can discover ` + "`/?wc-api=wc_payvify_gateway`" + ` effortlessly. Without HMAC validation, sending ` + "`{\"order_id\":\"1042\",\"status\":\"paid\"}`" + ` via ` + "`curl`" + ` would trigger instant digital download delivery for free.

### Rules for Secure Webhook Verification

1. **Hash the Exact Raw Request Bytes:** Compute HMAC-SHA256 over ` + "`file_get_contents('php://input')`" + ` **before** decoding and re-encoding JSON. Re-serializing decoded arrays in PHP alters whitespace or key ordering, invalidating valid cryptographic signatures.
2. **Use Constant-Time String Comparison:** Always use PHP's ` + "`hash_equals($expected, $provided)`" + ` (or Node.js ` + "`crypto.timingSafeEqual`" + `) so remote attackers cannot measure microsecond byte-comparison timing differences to forge signatures character by character.
3. **Enforce Idempotency:** Check ` + "`$order->is_paid()`" + ` before calling ` + "`payment_complete()`" + `. If a network hiccup causes a webhook retry after your server already processed the event, idempotent handlers return ` + "`HTTP 200 OK`" + ` cleanly without duplicating inventory reductions or customer emails.

` + "```php" + `
public function handle_webhook() {
    $raw_body  = file_get_contents( 'php://input' );
    $signature = isset( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] )
        ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ) )
        : '';

    if ( empty( $raw_body ) || empty( $signature ) || empty( $this->webhook_secret ) ) {
        status_header( 401 );
        exit( 'Missing webhook signature' );
    }

    $expected_sig = 'sha256=' . hash_hmac( 'sha256', $raw_body, $this->webhook_secret );

    if ( ! hash_equals( $expected_sig, $signature ) ) {
        status_header( 401 );
        exit( 'Invalid HMAC signature' );
    }

    $event = json_decode( $raw_body, true );
    if ( ! is_array( $event ) || ( $event['status'] ?? '' ) !== 'paid' ) {
        status_header( 200 );
        exit( 'Ignored non-paid state' );
    }

    $order = wc_get_order( absint( $event['order_id'] ?? 0 ) );
    if ( ! $order ) {
        status_header( 404 );
        exit( 'Order not found' );
    }

    if ( $order->is_paid() ) {
        status_header( 200 );
        exit( 'Already settled' );
    }

    $saved_invoice_id = $order->get_meta( '_payvify_invoice_id' );
    if ( $saved_invoice_id !== ( $event['invoice_id'] ?? '' ) ) {
        status_header( 400 );
        exit( 'Invoice ID mismatch' );
    }

    $tx_hash = sanitize_text_field( $event['tx_hash'] ?? '' );
    $order->add_order_note( sprintf(
        'Payvify non-custodial payment confirmed on %s (%s). TxHash: %s',
        sanitize_text_field( $event['network'] ?? '' ),
        sanitize_text_field( $event['currency'] ?? '' ),
        $tx_hash
    ) );
    $order->payment_complete( $tx_hash );

    status_header( 200 );
    exit( 'OK' );
}
` + "```" + `

## Handling Currency Conversion and Multi-Currency Stores

If your WooCommerce catalog prices items in USD, USDC and USDT map 1:1 with zero conversion drift. A store priced in EUR can send its euro totals as they are (` + "`amount_currency`" + ` EUR), and a customer paying in EURC then sends exactly that many EURC. If your store prices products in GBP, CAD or another currency, convert the order total to USD or EUR before calling ` + "`POST /api/v1/invoices`" + `, and record both the fiat invoice amount and settled stablecoin units in order metadata for clean VAT/GST accounting.

## Local Development and Webhook Debugging

When testing WooCommerce + Payvify locally on ` + "`http://localhost:3000`" + `:
1. Download ` + "`payvify-woocommerce.php`" + ` directly from ` + "`http://localhost:3000/docs/woocommerce`" + ` and drop it into ` + "`wp-content/plugins/payvify-woocommerce/`" + `.
2. Point the plugin's **API Base URL** setting to ` + "`http://localhost:3000`" + ` and select ` + "`base_sepolia`" + ` as your test network.
3. Paste your store's ` + "`pvf_live_...`" + ` API Key and ` + "`whsec_...`" + ` Webhook Secret from ` + "`http://localhost:3000/dashboard`" + `.
4. Place a test WooCommerce order, simulate or submit a Base Sepolia payment on the hosted checkout page, and inspect the exact HTTP ` + "`200 OK`" + ` response inside the **Webhook Delivery Logs** tab of your Payvify Dashboard.`,
  },
  {
    id: "blog_05_crypto_checkout_sxo",
    title:
      "Optimizing Crypto Checkout UX (SXO): Reducing Cart Abandonment with Layer-2 Stablecoins",
    slug: "optimizing-crypto-checkout-ux-sxo-reducing-cart-abandonment",
    meta_title:
      "Crypto Checkout UX & SXO Optimization | Reduce Cart Abandonment",
    meta_description:
      "Learn how Search Experience Optimization (SXO) and frictionless Web3 checkout design reduce cart abandonment using Layer-2 stablecoins, EIP-1193 switching, and live status feedback.",
    focus_keyword: "crypto checkout UX optimization",
    category: "Checkout UX & SXO",
    author_name: "Claire Moreau",
    author_role: "Head of Product Experience & SXO at Payvify",
    reviewer_name: "Devon Lindqvist, Senior Protocol Integration Engineer",
    reading_time: 10,
    published_at: "2026-11-12T16:00:00.000Z",
    faq_json: JSON.stringify([
      {
        question: "What causes high cart abandonment on legacy crypto checkout pages?",
        answer:
          "Legacy crypto checkouts suffer from 40% to 65% abandonment due to high L1 gas fees, confusing manual contract addresses without network warnings, slow 10-to-30-minute confirmation spinners, and mandatory account signups before payment.",
      },
      {
        question: "How does automatic EIP-1193 chain switching improve conversion rates?",
        answer:
          "When a customer clicks Pay with Wallet while connected to Ethereum Mainnet instead of Base or Arbitrum, automatic wallet_switchEthereumChain and wallet_addEthereumChain prompts switch their wallet in one click rather than showing a cryptic network error.",
      },
      {
        question: "Why should a checkout offer both Web3 Wallet Connect and QR Direct Transfer?",
        answer:
          "Desktop DeFi users prefer one-click browser wallet execution via PayvifyRouter, whereas mobile buyers and exchange users prefer scanning a QR code and copying an exact amount. Supporting both captures 100% of buyer segments.",
      },
      {
        question: "What is Search Experience Optimization (SXO) in fintech?",
        answer:
          "SXO unifies technical SEO discoverability with post-click user experience—combining sub-second page rendering, transparent fee calculators, verifiable security architecture, and zero-friction checkout conversion.",
      },
    ]),
    content: `## Why Most Crypto Checkouts Fail at the Final Mile

Getting a high-intent buyer from a search engine or AI recommendation to your pricing page is only half the battle. **Search Experience Optimization (SXO)** bridges technical organic visibility with post-click conversion engineering. Nowhere is SXO failure more visible—or more expensive—than on poorly designed cryptocurrency payment pages.

Across e-commerce benchmarks, conventional crypto payment widgets suffer abandonment rates exceeding **55%**, driven by five preventable UX anti-patterns:

1. **Surprise Gas Shock:** Presenting Ethereum Mainnet ERC-20 transfers where network gas adds $6.50 to a $20 purchase.
2. **Ambiguous Network Instructions:** Displaying a raw ` + "`0x...`" + ` address without prominently Locking the target network, causing buyers to fear sending funds on the wrong chain.
3. **Opaque Confirmation States:** Leaving the buyer staring at an unchanging spinner for ten minutes without showing mempool detection or live block confirmation progress.
4. **Forced Payer Registration or KYC Popups:** Interrupting checkout with invasive identity questionnaires on a simple $39 software tool purchase.
5. **Clipboard Truncation and Precision Errors:** Making mobile users manually type six decimal digits instead of providing one-tap copy buttons for both recipient address and exact token amount.

At Payvify, every pixel and state transition of the hosted payment experience (` + "`/pay/[invoice_id]`" + `) was engineered around empirical conversion ergonomics.

## Principle 1: Lead With Sub-Cent Layer-2 Networks

When a customer arrives at checkout, cognitive load and transaction cost determine whether they complete payment in 15 seconds or close the tab. Defaulting checkout options to **Base Mainnet**, **Arbitrum One**, and **Polygon**—while keeping **BNB Smart Chain** available for international USDT holders—ensures network gas stays below **$0.01** and block confirmations complete in **1 to 3 seconds**.

| Checkout UX Metric | Legacy L1 Crypto Checkout | Payvify L2 Optimized Checkout |
| :--- | :--- | :--- |
| **Average Network Gas Paid by Buyer** | $2.50 to $12.00 | **$0.004 to $0.03** |
| **Time From Broadcast to Paid Receipt** | 3 to 15 minutes | **2 to 6 seconds** |
| **Wallet Chain Mismatch Recovery** | Manual user troubleshooting | **Automatic ` + "`wallet_switchEthereumChain`" + `** |
| **Payer Account / KYC Required** | Often required above low thresholds | **Zero payer signup required** |
| **Mobile QR + Desktop Wallet Support** | Usually QR-only | **Dual EIP-1193 Router + QR Direct Mode** |

## Principle 2: Dual-Path Payment Ergonomics (Browser Wallet vs. Mobile QR)

Crypto buyers fall into two distinct behavioral cohorts, and forcing one cohort into the other's workflow destroys conversion:

### Cohort A: Desktop Browser Wallet Users (MetaMask, Rabby, Coinbase Wallet, Brave)
Desktop Web3 users expect one-click programmatic execution. They do not want to copy-paste hexadecimal strings or manually type decimal numbers. When Cohort A clicks **Pay with Connected Wallet** on a ` + "`router_split`" + ` invoice:
1. Payvify checks ` + "`window.ethereum`" + ` and inspects ` + "`eth_chainId`" + `.
2. If the user's wallet is on another network, Payvify automatically dispatches ` + "`wallet_switchEthereumChain`" + ` (and falls back cleanly to ` + "`wallet_addEthereumChain`" + ` with pre-filled RPC and block explorer metadata if the network is not yet added).
3. Payvify checks current ERC-20 ` + "`allowance(payer, routerAddress)`" + `. Only if allowance is insufficient does it prompt an exact-amount ` + "`approve`" + ` transaction, immediately followed by ` + "`processPayment`" + `.
4. The resulting ` + "`txHash`" + ` is submitted straight to the live polling endpoint so UI state switches to **Confirming On-Chain** within 300 milliseconds of broadcast.

### Cohort B: Mobile Wallet & Exchange Withdrawal Users
Buyers browsing on a laptop while holding USDT/USDC on a phone—or withdrawing from an exchange app—prefer scanning a high-contrast QR code. For ` + "`direct_p2p`" + ` invoices, Payvify renders a locally generated, zero-tracking SVG/Canvas QR code alongside **independent one-click copy buttons** for:
- The exact destination wallet address (` + "`0x...`" + `) with bold first-6 and last-4 character visual checksum highlighting so users can visually verify clipboard integrity against clipboard-hijacking malware.
- The exact deterministic amount (e.g., ` + "`25.0014`" + `), accompanied by a clear callout explaining that including the exact 4 decimals guarantees instant automatic order matching.

## Principle 3: Real-Time State Transparency Eliminates Post-Click Anxiety

Once a buyer broadcasts funds from their wallet, silence feels like failure. High-converting payment interfaces decompose post-broadcast verification into explicit, reassuring milestones:

1. **Awaiting Payment (` + "`pending`" + `):** Live {{invoice_expiry,adj}} countdown timer, network badge, canonical token contract verification link, and clear settlement breakdown.
2. **Transaction Detected (` + "`confirming`" + `):** Instant visual confirmation that the transaction hash has been located on-chain, displaying a live confirmation counter (e.g., ` + "`1 / {{confirmations:base,noun,title}} on Base`" + `) and a clickable block explorer link.
3. **Payment Settled (` + "`paid`" + `):** Verified cryptographic receipt showing settled timestamp, explorer link, and automatic countdown redirect back to the merchant's ` + "`success_url`" + ` for instant product access.

## Principle 4: Pre-Checkout Trust Signals for YMYL Financial Confidence

Because payment pages fall squarely under **Your Money or Your Life (YMYL)** scrutiny—both from search quality evaluators and cautious human buyers—trust transparency directly drives checkout completion:

- **Explicit Non-Custodial Verification:** Displaying the verified merchant payout address and ` + "`PayvifyRouter`" + ` contract link proves that funds are going straight to the merchant.
- **Zero-Tracking Local QR Generation:** Rendering QR codes locally inside the application rather than sending invoice addresses to third-party chart APIs prevents leaking customer IP-to-wallet correlations.
- **Responsive Mobile Layout & Accessible Controls:** Ensuring minimum 44x44px touch targets, semantic status live regions (` + "`aria-live=\"polite\"`" + `), and high-contrast dark surfaces (` + "`carbon-950`" + ` with crisp emerald status indicators) allows effortless completion on any mobile viewport.

When merchants combine sub-cent Layer-2 settlement with transparent, anxiety-free checkout UX, crypto ceases to be an experimental alternative payment method and becomes the highest-margin, highest-converting rail in their entire checkout stack.

## Principle 5: Core Web Vitals (LCP, INP, CLS) and Multi-RPC Reliability at Checkout

Search Experience Optimization does not stop at visual hierarchy; Google's page experience signals and real-world buyer patience depend directly on **Core Web Vitals**—specifically **Largest Contentful Paint (LCP)**, **Interaction to Next Paint (INP)**, and **Cumulative Layout Shift (CLS)**—as well as backend RPC resilience during traffic spikes.

### Eliminating Layout Shifts and Main-Thread Blocking

A frequent mistake in Web3 payment widgets is loading multi-megabyte wallet SDK bundles synchronously on initial render or injecting asynchronous QR images without reserved dimensions, causing jarring layout jumps right as a buyer taps *Copy Address*. High-performing checkout architecture eliminates all three bottlenecks:

1. **Sub-Second Server-Rendered Invoice Summary (LCP < 1.2s):** The invoice total, token symbol, network chain ID, and verified destination address render immediately in the initial Next.js server HTML response, before client hydration even begins.
2. **Reserved Intrinsic Containers (Zero CLS):** QR code frames, countdown badges, and optional confirmation banners occupy explicit, deterministic layout boxes so transitioning from ` + "`pending`" + ` to ` + "`confirming`" + ` never shifts interactive buttons under the user's cursor or thumb.
3. **Responsive Wallet Interactions (INP < 100ms):** Clicking *Pay Instantly with Web3 Wallet* or *Copy Exact Amount* provides immediate visual state transitions on the next animation frame while asynchronous ` + "`eth_chainId`" + ` and ` + "`allowance`" + ` RPC reads execute non-blockingly in the background.

### Multi-RPC Circuit Breakers Prevent Checkout Stalls

Even the cleanest checkout interface fails if its underlying blockchain RPC provider hits a rate limit (` + "`HTTP 429`" + `) or experiences regional downtime while verifying a customer's payment. Relying on a single hardcoded RPC endpoint means a temporary provider outage leaves buyers stuck on *Confirming* indefinitely.

Payvify pairs SXO frontend polish with an enterprise **Multi-RPC Failover Pool and Circuit Breaker**. Whenever an invoice status poll inspects receipts or event logs, the server routes requests across prioritized, encrypted RPC endpoints with automatic 4.5-second timeouts—transparently failing over to secondary providers and public nodes if a primary endpoint enters cooldown. As a result, block confirmation feedback remains instantaneous and dependable under peak checkout concurrency.`,
  },
  {
    id: "blog_06_cryptographic_api_security",
    title:
      "Cryptographic API Security for Web3 Merchants: AES-256-GCM Key Storage, HMAC Verification, and 2FA Wallet Locks",
    slug: "cryptographic-api-security-web3-merchants-aes-256-gcm-hmac-2fa",
    meta_title:
      "Web3 Merchant API Security: AES-256-GCM, HMAC & 2FA Wallet Locks",
    meta_description:
      "Architectural security guide covering AES-256-GCM authenticated encryption, triple-credential authentication, HMAC-SHA256 webhooks, and 2FA payout wallet locks.",
    focus_keyword: "cryptographic API security Web3 merchants",
    category: "Cryptography & OpsSec",
    author_name: "Marcus Vance",
    author_role: "Principal Web3 Security Architect at Payvify",
    reviewer_name: "Elena Rostova, Lead Smart Contract Auditor",
    reading_time: 11,
    published_at: "2026-11-19T08:45:00.000Z",
    faq_json: JSON.stringify([
      {
        question: "What is the biggest security threat to a non-custodial payment gateway if it never holds funds?",
        answer:
          "Because the gateway holds zero funds to steal directly, an attacker's primary objective shifts to payout address substitution—hijacking a merchant session or database record to swap the merchant's 0x payout wallet with the attacker's wallet for future invoices.",
      },
      {
        question: "Why use AES-256-GCM instead of AES-256-CBC for encrypting secrets at rest?",
        answer:
          "AES-256-GCM provides Authenticated Encryption with Associated Data (AEAD). Its 16-byte authentication tag detects any bit-flipping or ciphertext tampering before decryption completes, preventing padding-oracle and ciphertext-malleability attacks that plague unauthenticated CBC mode.",
      },
      {
        question: "Why does Payvify require Username, Password, AND a Personal Access Key at login?",
        answer:
          "Credential stuffing attacks rely on leaked username/password pairs from third-party breaches. Requiring a high-entropy 256-bit Personal Access Key (pvf_user_...) alongside bcrypt cost-12 password verification neutralizes credential stuffing completely.",
      },
      {
        question: "How do 2FA Wallet Locks protect both Merchants and Super Admins?",
        answer:
          "Even if an attacker obtains physical access to an unlocked workstation with an active session cookie, any attempt to modify a merchant store's payout address, platform treasury wallet, or global fee percentage requires confirming a fresh 6-digit OTP that expires in 5 minutes.",
      },
    ]),
    content: `## Threat Modeling a Non-Custodial Payment Gateway

When security architects design a custodial exchange, threat modeling revolves around hot-wallet private key isolation. When designing a **non-custodial payment processor**, the threat model changes fundamentally: **there are no wallet private keys on the server to steal**. Past revenues already sit irreversibly inside each merchant's self-custodial hardware wallet or multisig.

So how would a sophisticated adversary attack a non-custodial gateway? A rigorous threat model identifies four primary attack vectors:

1. **Payout Address Substitution:** Compromising a merchant's dashboard session to replace ` + "`wallet_base`" + ` or ` + "`wallet_arbitrum`" + ` with an attacker-controlled address so *future* customer invoices route funds to the attacker.
2. **Webhook Secret Exfiltration & Order Forgery:** Reading plaintext webhook secrets from a database backup to forge ` + "`X-Payvify-Signature`" + ` headers against merchant stores and steal digital inventory.
3. **Credential Stuffing & Session Hijacking:** Replaying leaked email/password combinations or stealing browser tokens via Cross-Site Scripting (XSS).
4. **Administrative Treasury Tampering:** Escalating privileges to alter platform treasury addresses or fee parameters.

Payvify neutralizes each of these four vectors through layered cryptographic controls implemented in ` + "`src/lib/security.ts`" + ` and enforced across every API route.

## Control Layer 1: Triple-Factor Registration and Login Architecture

Standard username-and-password authentication fails routinely because human-chosen passwords have low entropy and are reused across SaaS tools. Payvify replaces dual-field login with **triple-credential authentication** plus optional **Telegram / Local Console 2FA**:

1. **Username Identifier:** Case-normalized, sanitized, and decoupled from public email addresses to prevent account enumeration.
2. **Password Hashed via Bcrypt (Cost Factor 12):** Computed over 4,096 key-expansion rounds per login attempt, making offline GPU brute-forcing orders of magnitude slower than fast hashes.
3. **256-Bit Personal Access API Key (` + "`pvf_user_`" + ` + 64 hex chars):** Generated via Node.js ` + "`crypto.randomBytes(32)`" + ` at registration and displayed **only once** with mandatory backup confirmation. With $2^{256}$ possible keys, brute-forcing a Personal Access Key is physically impossible even if an adversary knows a user's password.

At authentication time, Payvify hashes the submitted ` + "`personal_api_key`" + ` with SHA-256 and compares it in **constant time** (` + "`crypto.timingSafeEqual`" + `) against ` + "`personal_key_hash`" + ` alongside ` + "`bcrypt.compare`" + `.

## Control Layer 2: Authenticated Encryption at Rest (AES-256-GCM)

Storing webhook secrets (` + "`whsec_...`" + `), merchant API keys (` + "`pvf_live_...`" + `), or optional recovery email addresses in plaintext inside SQLite or SQL backups creates unnecessary exposure if disk snapshots are mishandled.

Payvify encrypts every sensitive field at rest using **AES-256-GCM (Galois/Counter Mode)** keyed by the 32-byte ` + "`MASTER_ENCRYPTION_KEY`" + ` stored strictly in environment memory (` + "`.env.local`" + `):

` + "```typescript" + `
export function encryptAesGcm(plaintext: string): string {
  const key = getMasterKeyBuffer(); // 32 bytes (256 bits)
  const iv = crypto.randomBytes(12); // Fresh 96-bit NIST-recommended nonce per encryption
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag(); // 128-bit cryptographic integrity tag
  return [iv.toString("hex"), authTag.toString("hex"), encrypted.toString("hex")].join(":");
}
` + "```" + `

### Dual Hash + Ciphertext Indexing Pattern
For ` + "`X-Payvify-Key`" + ` API authentication on ` + "`POST /api/v1/invoices`" + `, decrypting every merchant row on every API call would be inefficient. Instead, Payvify stores:
- ` + "`api_key_hash`" + `: Deterministic ` + "`SHA-256`" + ` hex digest indexed (` + "`UNIQUE`" + `) in SQLite for $O(\\log N)$ constant-speed lookup during live invoice creation.
- ` + "`api_key_encrypted`" + `: Unique-IV ` + "`AES-256-GCM`" + ` ciphertext decrypted on-demand only when an authenticated merchant clicks *Reveal Key* inside ` + "`/dashboard`" + `—and immediately invalidated upon one-click **API Key Rotation**.

| Secret Asset | Storage Representation | Lookup / Verification Primitive |
| :--- | :--- | :--- |
| **Account Password** | ` + "`bcrypt`" + ` hash (cost 12, salted) | ` + "`bcrypt.compare()`" + ` |
| **Personal Access Key** | ` + "`SHA-256`" + ` hash + ` + "`AES-256-GCM`" + ` | ` + "`crypto.timingSafeEqual()`" + ` |
| **Merchant Store API Key** | Indexed ` + "`SHA-256`" + ` + ` + "`AES-256-GCM`" + ` | Indexed SQL lookup + timing-safe verify |
| **Store Webhook Secret** | ` + "`AES-256-GCM`" + ` (` + "`iv:tag:ciphertext`" + `) | Decrypted in-memory solely to sign HMAC |
| **Optional Contact Email** | ` + "`AES-256-GCM`" + ` (` + "`iv:tag:ciphertext`" + `) | Decrypted only for owner profile view |
| **2FA One-Time Passcodes** | Ephemeral ` + "`SHA-256`" + ` hash | Max 3 attempts, 5-minute TTL, burned on use |

## Control Layer 3: Step-Up 2FA Wallet Locks and Super Admin PIN Gates

Because **Payout Address Substitution** is the crown-jewel attack scenario in non-custodial systems, session cookies alone must never authorize changing where money flows.

Payvify enforces **Step-Up Wallet-Lock Verification** at two critical boundaries:

1. **Merchant Store Payout Updates:** Whenever a merchant with 2FA enabled modifies ` + "`wallet_base`" + `, ` + "`wallet_polygon`" + `, ` + "`wallet_arbitrum`" + `, ` + "`wallet_bsc`" + `, or ` + "`wallet_base_sepolia`" + `, the backend rejects the mutation unless accompanied by a fresh, unconsumed 6-digit OTP scoped specifically to ` + "`purpose = 'wallet_lock'`" + `.
2. **Super Admin Defense-in-Depth (` + "`/admin`" + `):** Accessing the Super Admin Control Center requires three independent gates:
   - Database-verified ` + "`role === 'super_admin'`" + ` (re-checked on every request against SQLite, never trusting stale JWT claims alone).
   - Verified 2FA session status (` + "`twoFaVerified === true`" + `).
   - Secondary ` + "`ADMIN_MASTER_PIN`" + ` verification elevating the ` + "`HttpOnly`" + ` JWT session.
   Furthermore, saving any modification to **Platform Fee Percentage** or **Per-Network Treasury Wallets** inside ` + "`/admin/settings`" + ` requires an additional fresh 6-digit Wallet-Lock OTP!

### Seamless Offline + Telegram 2FA Architecture
Cloud SMS 2FA is vulnerable to SIM-swapping and introduces third-party telecom dependencies that break local self-hosted deployments. Payvify dispatches 2FA codes via the **Telegram Bot API** (` + "`sendMessage`" + `) when ` + "`TELEGRAM_BOT_TOKEN`" + ` and ` + "`telegram_chat_id`" + ` are configured, while simultaneously printing a structured ` + "`[LOCAL 2FA OTP]`" + ` banner directly to the local server stdout console. Developers running ` + "`http://localhost:3000`" + ` completely offline enjoy full cryptographic OTP enforcement without external accounts.

## Control Layer 4: Strict Input Validation, CSP, and Sandboxed Ad Slots

Every external boundary in Payvify is guarded against injection and abuse:
- **Zod Schema Validation:** All JSON request bodies are validated against strict ` + "`zod`" + ` schemas verifying EVM address checksums, numeric bounds, URL protocols (` + "`http:`" + ` / ` + "`https:`" + ` only, blocking ` + "`javascript:`" + ` URIs), and string lengths.
- **SQLite Parameterized Queries & Rate Limiting:** Every SQLite statement uses bound ` + "`?`" + ` parameters (` + "`better-sqlite3`" + ` prepared statements), completely eliminating SQL injection, while the ` + "`rate_limits`" + ` table throttles login, registration, OTP, and API brute-force attempts per IP.
- **HttpOnly Session Cookies & CSP:** Session tokens use ` + "`HS256`" + ` signed JWTs (` + "`jose`" + `) stored inside ` + "`HttpOnly; SameSite=Lax`" + ` cookies inaccessible to ` + "`document.cookie`" + `, reinforced by strict ` + "`Content-Security-Policy`" + `, ` + "`X-Frame-Options: SAMEORIGIN`" + `, and ` + "`X-Content-Type-Options: nosniff`" + ` headers in ` + "`next.config.mjs`" + `.
- **Isolated Ad Rendering:** Custom crypto ad network snippets configured in ` + "`/admin/ads`" + ` render inside isolated ` + "`sandbox`" + ` ` + "`<iframe>`" + ` containers or native Sanitizer API + DOMPurify allowlists so third-party ad networks can never access merchant session DOM state or checkout wallet interactions.`,
  },
];
