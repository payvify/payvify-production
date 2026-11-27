# Payvify.io — Non-Custodial Crypto Payment Processor & Smart Contract Router (Carbon Local Edition)

Payvify Carbon is a complete, 100% local (`http://localhost:3000`), non-custodial stablecoin payment gateway, Solidity atomic payment router (`PayvifyRouter.sol`), and multi-chain merchant orchestration platform built with **Next.js App Router**, **SQLite WAL (`better-sqlite3`)**, **`viem`**, **Hardhat**, and **OpenZeppelin**.

No external cloud databases, no Vercel CLI pipelines, and no third-party SaaS indexers are required. On first boot, Payvify automatically initializes `./data/payvify.db` in Write-Ahead Logging (WAL) mode and seeds default platform settings (`0.50%` routing fee), all 6 crypto ad monetization slots, and 6 long-form (1,000+ word) technical research articles.

---

## 1. Quick Start (Windows PowerShell)

Open **Windows PowerShell** and run:

```powershell
cd "C:\Users\butuc\Desktop\Payvify Project CARBON"
npm install
npm run dev
```

Open **`http://localhost:3000`** in your browser.

> **Pre-Configured Environment:** `.env.local` is already pre-configured with freshly generated 256-bit hex secrets (`MASTER_ENCRYPTION_KEY` and `JWT_SECRET`), `NEXT_PUBLIC_ENABLE_TESTNET=true`, and default `ADMIN_MASTER_PIN=849204`.

---

## 2. Registering a Merchant Account & Promoting to Super Admin

### Step A: Register Your First Account
1. Navigate to **`http://localhost:3000/register`**.
2. Enter a `username`, `password` (min. 10 characters), and any valid `0x...` EVM payout wallet address (e.g., `0x71C7656EC7ab88b098defB751B7401B5f6d8976F`).
3. **Save your `Personal Access API Key` (`pvf_user_...`)** shown once on registration. Payvify requires `username` + `password` + `pvf_user_...` at `/login`.

### Step B: Promote Your Account to `super_admin` (PowerShell)
In a PowerShell window inside `C:\Users\butuc\Desktop\Payvify Project CARBON`, run:

```powershell
# Promotes the first registered user automatically:
npm run admin:promote

# Or specify an exact username:
npm run admin:promote -- your_username
```

### Step C: Sign In & Unlock `/admin`
1. Go to **`http://localhost:3000/login`** and enter your `username`, `password`, and `Personal Access API Key`.
2. Because `super_admin` enforces mandatory 2FA, check your PowerShell terminal running `npm run dev` for the **`[LOCAL 2FA OTP]`** banner (also delivered via Telegram if `TELEGRAM_BOT_TOKEN` is set) and enter the 6-digit code.
3. Open **`http://localhost:3000/admin`** and enter the secondary **`ADMIN_MASTER_PIN`** (`849204` in `.env.local`).
4. Explore all Super Admin modules:
   - **`/admin`**: Live GMV, platform fee earnings, merchant verification/ban controls, global invoice explorer, and `security_logs` viewer.
   - **`/admin/settings`**: Global Platform Fee slider (`0.05%` steps up to `5.00%`), 0% Promo Mode toggle, per-network Treasury Wallets, per-network `PayvifyRouter` addresses, and 2FA Wallet-Lock OTP enforcement.
   - **`/admin/ads`**: Manage 6 ad slots (`header_banner`, `checkout_top`, `checkout_verifying`, `checkout_bottom`, `blog_sidebar`, `footer_banner`) with safe sandboxed live preview and impression counters.
   - **`/admin/blog`**: Full Markdown Blog & SEO/GEO CMS with `FAQPage` JSON-LD schema editor.

---

## 3. Unified Dual-Mode Dashboard (`/dashboard`) & Testing Locally

Every account at **`http://localhost:3000/dashboard`** includes a 1-click **Dual-Mode Switcher** persisted via `PATCH /api/user/mode` in `./data/payvify.db`:

- **Freelancer Mode (No-Code — Default):**
  - **10-Second Payment Link & PDF QR Generator:** Generate shareable links with either a **Fixed Price** or **Client Enters Amount** (`allow_open_amount`), plus one-click downloadable high-contrast PNG QR codes for PDF invoices.
  - **Public Freelancer Profile (`http://localhost:3000/@[username]`):** Rewritten cleanly to `/u/[username]`, displaying your username, bio, verified badge, and an embedded direct USDC/USDT checkout widget routed through the `0.5%` platform fee logic.
  - **Net Income & Accounting Ledger:** Reconciles gross payments, `0.5%` platform fees, net stablecoins settled in your wallet, clickable block explorer links, and 1-click **Export CSV**.
- **Developer & Store Mode:**
  - Multi-store manager, AES-256-GCM encrypted `X-Payvify-Key` (`pvf_live_...`) & `Webhook Secret` (`whsec_...`) reveal/rotation, HTTP Webhook Delivery Logs with a **JSON Payload Inspector** and 1-click **Resend Webhook**, plus direct shortcuts to `/docs` and downloadable `payvify-woocommerce.php`.

### End-to-End Local Sandbox Walkthrough
1. Log in and open **`http://localhost:3000/dashboard`**.
2. Create either a fixed or open-amount **Base Sepolia Testnet** invoice (or open **`http://localhost:3000/@your_username`**).
3. Open the generated `http://localhost:3000/pay/inv_...` checkout link:
   - **Web3 Browser Wallet:** Connect MetaMask/Rabby/Coinbase Wallet to test EIP-1193 automatic chain switching and ERC-20 settlement.
   - **QR / Direct Transfer:** Inspect the locally generated EIP-681 QR code and deterministic 4-decimal micro-offset (`direct_p2p` mode).
   - **1-Click Local Testnet Simulator:** Click **Simulate Testnet Payment** on any `base_sepolia` invoice to immediately transition the invoice to `paid` and dispatch a signed HMAC-SHA256 webhook (`X-Payvify-Signature: sha256=...`).
4. Switch to **Developer & Stores** mode in `/dashboard` -> **Webhook Delivery Logs** to inspect the JSON payload or click **Resend Webhook**, or switch to **Freelancer (No-Code)** mode to click **Export CSV**.

### REST API v1 Quick Test (PowerShell)

Decrypt and copy your store's `pvf_live_...` API Key from `/dashboard` -> **Stores & API Keys**, then run:

```powershell
$headers = @{
  "Content-Type"  = "application/json"
  "X-Payvify-Key" = "pvf_live_replace_with_your_store_key"
}

$body = @{
  amount       = 25.00
  currency     = "USDC"
  network      = "base_sepolia"
  order_id     = "PS-TEST-1001"
  callback_url = "http://localhost:3000/api/ads/impression"
  success_url  = "http://localhost:3000/dashboard"
} | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/invoices" -Headers $headers -Body $body
```

---

## 4. Compiling & Deploying `PayvifyRouter.sol` (Hardhat)

`contracts/PayvifyRouter.sol` is an audited-style Solidity `^0.8.20` singleton splitter using OpenZeppelin `ReentrancyGuard`, `SafeERC20`, and `Ownable` with a hardcoded `MAX_FEE_BPS = 500` (5.00% maximum cap).

### Compile Smart Contract Locally
```powershell
npm run compile:contracts
```

### Deploy to Base Sepolia or Mainnets
1. Add your deployer wallet private key (`DEPLOYER_PRIVATE_KEY=0x...`) and verify your `TREASURY_WALLET_*` addresses in `.env.local`.
2. Run the target deployment script (estimates gas automatically prior to broadcast):

```powershell
# Deploy to Base Sepolia Testnet
npm run deploy:base-sepolia

# Deploy to Production Networks
npm run deploy:base
npm run deploy:polygon
npm run deploy:arbitrum
npm run deploy:bsc
```

3. Copy the printed `PayvifyRouter` contract address and paste it into **`http://localhost:3000/admin/settings`** for that network to switch invoices on that chain from `direct_p2p` fallback to atomic `router_split` mode.

---

## 5. SEO, GEO, AIO & WooCommerce Endpoints

- **WooCommerce Plugin Download:** `http://localhost:3000/docs/woocommerce` (`payvify-woocommerce.php`)
- **REST API Reference:** `http://localhost:3000/docs`
- **Technical Research Blog:** `http://localhost:3000/blog`
- **Dynamic XML Sitemap:** `http://localhost:3000/sitemap.xml`
- **Crawler & AI Bot Rules:** `http://localhost:3000/robots.txt`
- **LLM Summary & Full Corpus:** `http://localhost:3000/llms.txt` and `http://localhost:3000/llms-full.txt`
