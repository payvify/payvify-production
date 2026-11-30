import React from "react";
import type { Metadata } from "next";
import {
  ShieldCheck,
  Lock,
  Cpu,
  KeyRound,
  Webhook,
  CheckCircle2,
  ShieldAlert,
  Server,
  RefreshCcw,
} from "lucide-react";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RpcFailoverDiagram } from "@/components/RpcFailoverDiagram";
import { RevealOnScroll } from "@/components/RevealOnScroll";
import { ProtectedEmail } from "@/components/ProtectedEmail";
import Link from "next/link";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Cryptographic & Smart Contract Security Architecture | Vulnerability Disclosure",
    description:
      "Deep technical breakdown of Payvify's non-custodial security model: PayvifyRouter.sol invariants, AES-256-GCM encryption, 2FA wallet locks, replay prevention, and responsible disclosure policy.",
    path: "/security",
    keywords: [
      "Payvify security",
      "non-custodial smart contract security",
      "AES-256-GCM API vault",
      "HMAC-SHA256 webhooks",
      "responsible vulnerability disclosure",
    ],
  });
}

const SECURITY_FAQS = [
  {
    question: "Does Payvify ever store merchant or payer wallet private keys?",
    answer:
      "Never. Payvify stores only public destination addresses (EVM 0x, Solana Base58, and Bitcoin Bech32/Base58) for routing settlements. Private keys remain strictly inside the merchant's hardware or multisig wallet and the customer's self-custodial wallet.",
  },
  {
    question: "How are Merchant API Keys, RPC URLs, and Webhook Secrets stored in PostgreSQL?",
    answer:
      "API keys are indexed via deterministic SHA-256 hashes for constant-time authentication, while revealable secrets (pvf_live_..., whsec_...), private RPC endpoint URLs, external Vault keys, and optional recovery emails are encrypted at rest in PostgreSQL using AES-256-GCM with unique 12-byte random IVs and 128-bit authentication tags.",
  },
  {
    question: "How does Payvify prevent transaction hash replay attacks across invoices?",
    answer:
      "Replay protection operates at two independent layers. On-chain, PayvifyRouter.sol marks a payment as processed before any token call, so the same payment cannot execute twice. Off-chain, a transaction can settle only one invoice (enforced by a unique database index and reported as TX_REPLAY_REJECTED), the network must match the invoice (WRONG_NETWORK), and an invoice that is already paid cannot be settled again (INVOICE_ALREADY_PAID).",
  },
  {
    question: "What happens if an attacker compromises a merchant's session cookie?",
    answer:
      "When 2FA is enabled on an account, changing payout wallets requires a fresh one-time code, and changing where codes are delivered requires a code from the current channel. Platform fee, treasury and router settings always require step-up verification (master PIN or a current 2FA code). Without 2FA, a stolen merchant session can change that merchant's payout wallets, so enabling 2FA is strongly recommended.",
  },
];

export default function SecurityPage() {
  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: "Payvify Cryptographic & Smart Contract Security Architecture",
          description:
            "Technical breakdown of non-custodial Solidity routing, AES-256-GCM credential encryption, 2FA wallet locks, replay prevention, and vulnerability disclosure.",
          path: "/security",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Security Architecture", path: "/security" },
        ]}
        faqs={SECURITY_FAQS}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <header className="space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Zero-Custody Defense-in-Depth</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Cryptographic &amp; Smart Contract Security Architecture
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Payvify is architected on a single foundational axiom: the safest custodial hot wallet is one that does not exist. Every protocol and application boundary is engineered to eliminate custodial honeypots, prevent payout address substitution, and reject transaction replay attacks.
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <Cpu className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              1. Stateless Atomic Smart Contract Router
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              <code className="font-mono text-emerald-300">PayvifyRouter.sol</code> (Solidity ^0.8.20) is non-upgradeable and never takes custody of a payment: tokens move from the payer to the merchant and treasury inside the payer&apos;s own transaction. Using OpenZeppelin <code className="font-mono">ReentrancyGuard</code> and <code className="font-mono">SafeERC20</code>, it executes merchant and treasury transfers atomically inside the payer&apos;s transaction and enforces an immutable <code className="font-mono">MAX_FEE_BPS = 500</code> (5.00%) ceiling. The contract owner can change the fee up to that ceiling, the treasury address and the token whitelist, and can return tokens that were sent to the contract by mistake (the contract never holds a payment, so there is nothing else to move). The contract has not had a third-party audit.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <Lock className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              2. AES-256-GCM Authenticated Vault
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Merchant Store API Keys, HMAC Webhook Secrets, private Multi-RPC endpoint URLs, and optional recovery emails are encrypted at rest using 256-bit <code className="font-mono text-emerald-300">AES-256-GCM</code> with unique 96-bit random IVs and 128-bit authentication tags.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <KeyRound className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              3. Triple-Credential Auth &amp; 2FA Wallet Locks
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Sign-in requires Username, bcrypt cost-12 Password, AND a 256-bit Personal Access Key (<code className="font-mono">pvf_user_...</code>). With 2FA enabled, modifying store payout wallets requires a one-time code. Treasury, router and fee settings always require step-up verification.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <Webhook className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              4. Constant-Time HMAC-SHA256 Webhooks
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Order fulfillment callbacks carry <code className="font-mono text-emerald-300">X-Payvify-Signature: sha256=...</code> computed over raw UTF-8 payload bytes, verified via <code className="font-mono">crypto.timingSafeEqual</code> / <code className="font-mono">hash_equals</code> to prevent forgery and timing side-channels.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <RefreshCcw className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              5. Dual-Layer Anti-Replay Verification
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Both <code className="font-mono">PayvifyRouter.sol</code> (which refuses to route the same payment twice) and <code className="font-mono">POST /api/verify-payment</code> enforce strict transaction-to-invoice binding, rejecting cross-invoice hash reuse (<code className="font-mono">TX_REPLAY_REJECTED</code>), chain mismatches (<code className="font-mono">WRONG_NETWORK</code>), and underpaid token transfers.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3 payvify-spotlight-card">
            <Server className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              6. Masked Multi-RPC Circuit Breakers
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Custom RPC endpoints are stored encrypted and are never sent to client browsers; the checkout uses public RPC endpoints for wallet network setup. Rate-limited or degraded RPC providers are isolated in exponential cooldowns while verification seamlessly fails over to secondary nodes.
            </p>
          </div>
        </div>

        {/* Interactive Multi-RPC Failover Circuit-Breaker Visualizer */}
        <RevealOnScroll>
          <RpcFailoverDiagram />
        </RevealOnScroll>

        {/* AML & No-KYC Compliance Cross-Reference */}
        <RevealOnScroll className="p-6 rounded-2xl bg-carbon-900/80 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
              Automated Sanctions &amp; Exploit Hygiene
            </div>
            <h2 className="text-lg font-bold text-white">
              Non-Custodial No-KYC Architecture + Real-Time AML Address Screening
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Review how Payvify pairs zero-custody smart contract settlement with automated OFAC/exploit address screening and exportable tax ledgers.
            </p>
          </div>
          <Link
            href="/no-kyc-compliance"
            className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
          >
            Read No-KYC &amp; AML Architecture
          </Link>
        </RevealOnScroll>

        <section className="p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
          <h2 className="text-xl font-bold text-white">
            Application &amp; Transport Hardening Checklist
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-slate-300">
            {[
              "Strict Content-Security-Policy (CSP), HSTS, and X-Frame-Options: SAMEORIGIN headers",
              "HttpOnly + SameSite=Lax HS256 signed session cookies via jose",
              "Parameterized PostgreSQL prepared queries over TLS (zero SQL injection surface)",
              "Strict Zod runtime validation across all API, Admin, and Auth payloads",
              "PostgreSQL-backed IP rate limiting across login, registration, OTP, and verification routes",
              "Native Sanitizer API + DOMPurify & GDPR consent-gated sandboxed ad slots",
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Responsible Vulnerability Disclosure Policy */}
        <section
          id="vulnerability-disclosure"
          className="p-7 rounded-2xl bg-carbon-900 border border-emerald-500/35 space-y-4 scroll-mt-24"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              Responsible Vulnerability Disclosure Policy &amp; Safe Harbor
            </h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Payvify welcomes independent security researchers, smart contract auditors, and cryptographers reviewing our router contracts and gateway stack. Good-faith security research conducted in accordance with this policy is authorized under safe harbor:
          </p>
          <ul className="space-y-2 text-xs sm:text-sm text-slate-300 list-disc pl-5 marker:text-emerald-400">
            <li>
              <strong>In-Scope Targets:</strong> <code className="font-mono">PayvifyRouter.sol</code> smart contract logic, on-chain payment verification (<code className="font-mono">/api/verify-payment</code>), cryptographic key storage, authentication/2FA flows, and webhook signature generation.
            </li>
            <li>
              <strong>Safe Testing Rules:</strong> Perform all exploit reproduction strictly on local Hardhat forks or <strong>Base Sepolia Testnet</strong>. Never attempt denial-of-service floods, social engineering, or unauthorized modification of third-party merchant data.
            </li>
            <li>
              <strong>Reporting:</strong> Submit reproducible Proof-of-Concept reports to <code className="font-mono text-emerald-300"><ProtectedEmail address="security@payvify.io" className="text-emerald-300 underline underline-offset-4" /></code>. We aim to acknowledge critical findings within 24 hours and to coordinate a fix as quickly as the issue allows.
            </li>
          </ul>
        </section>

        <FaqAccordion
          title="Security & Custody Verification FAQs"
          items={SECURITY_FAQS}
        />
      </div>
    </>
  );
}
