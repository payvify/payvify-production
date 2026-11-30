import React from "react";
import Link from "next/link";
import { formatUsdForText } from "@/lib/settings-text";

const NODE_FILL = "#0a0f18";
const NODE_STROKE = "rgba(148, 163, 184, 0.35)";
const EMERALD = "#10b981";
const AMBER = "#f59e0b";
const TEXT = "#f8fafc";
const MUTED = "#94a3b8";
const EMERALD_TEXT = "#6ee7b7";
const AMBER_TEXT = "#fcd34d";

function money(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function Arrow({ id, color }: { id: string; color: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 10 10"
      refX="9"
      refY="5"
      markerWidth="10"
      markerHeight="10"
      markerUnits="userSpaceOnUse"
      orient="auto-start-reverse"
    >
      <path d="M0 0L10 5L0 10z" fill={color} />
    </marker>
  );
}

/** A connector the money moves along: dashes flow toward the arrow. */
function Flow({ d, marker, color = EMERALD, moving = true }: { d: string; marker: string; color?: string; moving?: boolean }) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeDasharray="6 6"
      className={moving ? "payvify-flow-dash-slow" : undefined}
      markerEnd={`url(#${marker})`}
    />
  );
}

interface Amounts {
  total: string;
  net: string;
  fee: string;
  netPct: string;
  feePct: string;
  /** The fee balance limit as shown, e.g. "$150" (the super admin setting). */
  limit: string;
  /** The same limit for screen readers, e.g. "150 dollars". */
  limitSpoken: string;
}

function SplitHorizontal({ a, idPrefix }: { a: Amounts; idPrefix: string }) {
  return (
    <svg viewBox="0 0 1000 240" className="hidden lg:block w-full h-auto" role="img" aria-label={`Split in one transaction: the customer's wallet sends ${a.total} USDC to the PayvifyRouter contract, or one Solana transaction, which pays ${a.net} to your wallet and ${a.fee} to Payvify in the same block.`}>
      <defs>
        <Arrow id={`${idPrefix}-pv-split-h-arrow`} color={EMERALD} />
      </defs>
      <rect x="1" y="85" width="220" height="70" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="24" y="114" fill={TEXT} fontSize="17" fontWeight="700">Customer&apos;s wallet</text>
      <text x="24" y="138" fill={MUTED} fontSize="14">Sends {a.total} USDC</text>

      <Flow d="M221 120H328" marker={`${idPrefix}-pv-split-h-arrow`} />

      <rect x="330" y="65" width="290" height="110" rx="16" fill="rgba(16, 185, 129, 0.08)" stroke={EMERALD} strokeWidth="1.5" />
      <text x="354" y="100" fill={TEXT} fontSize="17" fontWeight="700">PayvifyRouter contract</text>
      <text x="354" y="125" fill={MUTED} fontSize="14">or one Solana transaction</text>
      <text x="354" y="152" fill={EMERALD_TEXT} fontSize="14">Both transfers in one block</text>

      <Flow d="M620 120C684 120 676 50 738 50" marker={`${idPrefix}-pv-split-h-arrow`} />
      <Flow d="M620 120C684 120 676 190 738 190" marker={`${idPrefix}-pv-split-h-arrow`} />

      <rect x="740" y="10" width="259" height="80" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="764" y="44" fill={TEXT} fontSize="17" fontWeight="700">Your wallet</text>
      <text x="764" y="70" fill={EMERALD_TEXT} fontSize="15">{a.net} USDC ({a.netPct}%)</text>

      <rect x="740" y="150" width="259" height="80" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="764" y="184" fill={TEXT} fontSize="17" fontWeight="700">Payvify</text>
      <text x="764" y="210" fill={MUTED} fontSize="15">{a.fee} USDC ({a.feePct}%)</text>
    </svg>
  );
}

function SplitVertical({ a, idPrefix }: { a: Amounts; idPrefix: string }) {
  return (
    <svg viewBox="0 0 360 392" className="lg:hidden w-full max-w-[420px] mx-auto h-auto" role="img" aria-label={`Split in one transaction: the customer's wallet sends ${a.total} USDC to the PayvifyRouter contract, or one Solana transaction, which pays ${a.net} to your wallet and ${a.fee} to Payvify in the same block.`}>
      <defs>
        <Arrow id={`${idPrefix}-pv-split-v-arrow`} color={EMERALD} />
      </defs>
      <rect x="60" y="1" width="240" height="70" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="180" y="31" textAnchor="middle" fill={TEXT} fontSize="17" fontWeight="700">Customer&apos;s wallet</text>
      <text x="180" y="55" textAnchor="middle" fill={MUTED} fontSize="14">Sends {a.total} USDC</text>

      <Flow d="M180 71V118" marker={`${idPrefix}-pv-split-v-arrow`} />

      <rect x="20" y="120" width="320" height="100" rx="16" fill="rgba(16, 185, 129, 0.08)" stroke={EMERALD} strokeWidth="1.5" />
      <text x="180" y="153" textAnchor="middle" fill={TEXT} fontSize="17" fontWeight="700">PayvifyRouter contract</text>
      <text x="180" y="177" textAnchor="middle" fill={MUTED} fontSize="14">or one Solana transaction</text>
      <text x="180" y="201" textAnchor="middle" fill={EMERALD_TEXT} fontSize="14">Both transfers in one block</text>

      <Flow d="M180 220C180 262 88 254 88 298" marker={`${idPrefix}-pv-split-v-arrow`} />
      <Flow d="M180 220C180 262 272 254 272 298" marker={`${idPrefix}-pv-split-v-arrow`} />

      <rect x="1" y="300" width="174" height="90" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="88" y="336" textAnchor="middle" fill={TEXT} fontSize="16" fontWeight="700">Your wallet</text>
      <text x="88" y="362" textAnchor="middle" fill={EMERALD_TEXT} fontSize="14">{a.net} ({a.netPct}%)</text>

      <rect x="185" y="300" width="174" height="90" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="272" y="336" textAnchor="middle" fill={TEXT} fontSize="16" fontWeight="700">Payvify</text>
      <text x="272" y="362" textAnchor="middle" fill={MUTED} fontSize="14">{a.fee} ({a.feePct}%)</text>
    </svg>
  );
}

function DirectHorizontal({ a, coin, idPrefix }: { a: Amounts; coin: string; idPrefix: string }) {
  return (
    <svg viewBox="0 0 1000 250" className="hidden lg:block w-full h-auto" role="img" aria-label={`Paid in full: the customer's wallet sends the whole ${a.total} dollars in ${coin} to your wallet. Payvify checks the payment on-chain and adds ${a.fee} to your fee balance, which pauses these methods when it reaches ${a.limitSpoken}.`}>
      <defs>
        <Arrow id={`${idPrefix}-pv-direct-h-arrow`} color={EMERALD} />
        <Arrow id={`${idPrefix}-pv-direct-h-arrow-muted`} color={MUTED} />
        <Arrow id={`${idPrefix}-pv-direct-h-arrow-amber`} color={AMBER} />
      </defs>
      <rect x="1" y="10" width="220" height="80" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="24" y="44" fill={TEXT} fontSize="17" fontWeight="700">Customer&apos;s wallet</text>
      <text x="24" y="70" fill={MUTED} fontSize="14">Sends ${a.total} in {coin}</text>

      <Flow d="M221 50H738" marker={`${idPrefix}-pv-direct-h-arrow`} />
      <text x="476" y="36" textAnchor="middle" fill={EMERALD_TEXT} fontSize="14">The whole payment</text>

      <rect x="740" y="10" width="259" height="80" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="764" y="44" fill={TEXT} fontSize="17" fontWeight="700">Your wallet</text>
      <text x="764" y="70" fill={EMERALD_TEXT} fontSize="15">Receives 100%</text>

      <Flow d="M476 56V158" marker={`${idPrefix}-pv-direct-h-arrow-muted`} color={MUTED} moving={false} />
      <text x="490" y="112" fill={MUTED} fontSize="13">checked on-chain</text>

      <rect x="330" y="160" width="292" height="80" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="354" y="194" fill={TEXT} fontSize="17" fontWeight="700">Payvify records the fee</text>
      <text x="354" y="220" fill={MUTED} fontSize="14">{a.fee} added to your fee balance</text>

      <Flow d="M622 200H738" marker={`${idPrefix}-pv-direct-h-arrow-amber`} color={AMBER} />

      <rect x="740" y="160" width="259" height="80" rx="14" fill="rgba(245, 158, 11, 0.08)" stroke={AMBER} strokeWidth="1.5" />
      <text x="764" y="194" fill={TEXT} fontSize="17" fontWeight="700">Your fee balance</text>
      <text x="764" y="220" fill={AMBER_TEXT} fontSize="14">{`At ${a.limit} these methods pause`}</text>
    </svg>
  );
}

function DirectVertical({ a, coin, idPrefix }: { a: Amounts; coin: string; idPrefix: string }) {
  return (
    <svg viewBox="0 0 360 472" className="lg:hidden w-full max-w-[420px] mx-auto h-auto" role="img" aria-label={`Paid in full: the customer's wallet sends the whole ${a.total} dollars in ${coin} to your wallet. Payvify checks the payment on-chain and adds ${a.fee} to your fee balance, which pauses these methods when it reaches ${a.limitSpoken}.`}>
      <defs>
        <Arrow id={`${idPrefix}-pv-direct-v-arrow`} color={EMERALD} />
        <Arrow id={`${idPrefix}-pv-direct-v-arrow-muted`} color={MUTED} />
        <Arrow id={`${idPrefix}-pv-direct-v-arrow-amber`} color={AMBER} />
      </defs>
      <rect x="60" y="1" width="240" height="70" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="180" y="31" textAnchor="middle" fill={TEXT} fontSize="17" fontWeight="700">Customer&apos;s wallet</text>
      <text x="180" y="55" textAnchor="middle" fill={MUTED} fontSize="14">Sends ${a.total} in {coin}</text>

      <Flow d="M180 71V148" marker={`${idPrefix}-pv-direct-v-arrow`} />
      <text x="194" y="114" fill={EMERALD_TEXT} fontSize="13">The whole payment</text>

      <rect x="60" y="150" width="240" height="70" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="180" y="180" textAnchor="middle" fill={TEXT} fontSize="17" fontWeight="700">Your wallet</text>
      <text x="180" y="204" textAnchor="middle" fill={EMERALD_TEXT} fontSize="14">Receives 100%</text>

      <Flow d="M180 220V278" marker={`${idPrefix}-pv-direct-v-arrow-muted`} color={MUTED} moving={false} />
      <text x="194" y="253" fill={MUTED} fontSize="13">checked on-chain</text>

      <rect x="20" y="280" width="320" height="70" rx="14" fill={NODE_FILL} stroke={NODE_STROKE} strokeWidth="1.5" />
      <text x="180" y="310" textAnchor="middle" fill={TEXT} fontSize="17" fontWeight="700">Payvify records the fee</text>
      <text x="180" y="334" textAnchor="middle" fill={MUTED} fontSize="14">{a.fee} added to your fee balance</text>

      <Flow d="M180 350V398" marker={`${idPrefix}-pv-direct-v-arrow-amber`} color={AMBER} />

      <rect x="20" y="400" width="320" height="70" rx="14" fill="rgba(245, 158, 11, 0.08)" stroke={AMBER} strokeWidth="1.5" />
      <text x="180" y="430" textAnchor="middle" fill={TEXT} fontSize="17" fontWeight="700">Your fee balance</text>
      <text x="180" y="454" textAnchor="middle" fill={AMBER_TEXT} fontSize="14">{`At ${a.limit} these methods pause`}</text>
    </svg>
  );
}

/**
 * The example amounts of the diagrams, and the fee balance limit they name.
 * `feeLimitUsd` is the platform limit set in the super admin (the page reads
 * it with getSettingsTextValues), so the diagrams follow a change at once.
 */
function amountsFor(feePercent: number, feeLimitUsd: number): Amounts {
  const feePct = Number.isFinite(feePercent) && feePercent > 0 ? feePercent : 0;
  const total = 1250;
  const fee = Math.round(total * feePct) / 100;
  const limit = formatUsdForText(feeLimitUsd);
  return {
    total: money(total),
    net: money(total - fee),
    fee: money(fee),
    netPct: String(Number((100 - feePct).toFixed(2))),
    feePct: String(Number(feePct.toFixed(2))),
    limit,
    limitSpoken: `${limit.replace(/^\$/, "")} dollars`,
  };
}

/**
 * One settlement diagram (horizontal on wide screens, vertical on phones),
 * for the network and coin pages. `feeLimitUsd` is the platform fee balance
 * limit the direct diagram names.
 */
export function SettlementLaneFigure({
  kind,
  coin,
  feePercent,
  feeLimitUsd,
}: {
  kind: "split" | "direct";
  coin: string;
  feePercent: number;
  feeLimitUsd: number;
}) {
  const a = amountsFor(feePercent, feeLimitUsd);
  return kind === "split" ? (
    <>
      <SplitHorizontal a={a} idPrefix="lane" />
      <SplitVertical a={a} idPrefix="lane" />
    </>
  ) : (
    <>
      <DirectHorizontal a={a} coin={coin} idPrefix="lane" />
      <DirectVertical a={a} coin={coin} idPrefix="lane" />
    </>
  );
}

/**
 * Where a payment's money goes: split on-chain where the network allows it,
 * otherwise paid in full with the fee added to the merchant's fee balance,
 * which pauses those methods at `feeLimitUsd` (the platform limit set in the
 * super admin).
 */
export function MoneyFlowSchematic({ feePercent, feeLimitUsd }: { feePercent: number; feeLimitUsd: number }) {
  const amounts = amountsFor(feePercent, feeLimitUsd);

  return (
    <section id="architecture" aria-labelledby="money-flow-heading" className="cv-auto scroll-mt-24 space-y-10">
      <div className="max-w-3xl">
        <h2 id="money-flow-heading" className="pv-h2">
          Where the money goes
        </h2>
        <p className="pv-lead">
          Your customer always pays you directly. Payvify collects its {amounts.feePct}% in one of two
          ways, depending on what the network allows.
        </p>
      </div>

      <div className="pv-lane pv-lane-split">
        <div className="pv-lane-text">
          <h3 className="text-xl font-bold text-white">Split in the same transaction</h3>
          <p className="text-sm text-emerald-300/90">
            <Link href="/networks/base" className="hover:underline">Base</Link>,{" "}
            <Link href="/networks/polygon" className="hover:underline">Polygon</Link>,{" "}
            <Link href="/networks/arbitrum" className="hover:underline">Arbitrum One</Link> and{" "}
            <Link href="/networks/bnb-chain" className="hover:underline">BNB Chain</Link> for USDC and USDT;{" "}
            <Link href="/networks/solana" className="hover:underline">Solana</Link> for USDC, USDT, EURC and SOL.
          </p>
          <p className="text-sm text-slate-300 leading-relaxed">
            On EVM networks the customer&apos;s wallet pays through PayvifyRouter, a contract that sends{" "}
            {amounts.netPct}% to your address and {amounts.feePct}% to Payvify in one transaction. The
            contract caps its own fee at 5% (<code className="font-mono text-emerald-300">MAX_FEE_BPS = 500</code>).
            On Solana, the checkout builds a single transaction that carries both transfers. Either the
            whole payment happens or none of it does, so nothing is ever left in between.
          </p>
        </div>
        <div className="pv-lane-figure">
          <SplitHorizontal a={amounts} idPrefix="home" />
          <SplitVertical a={amounts} idPrefix="home" />
        </div>
      </div>

      <div className="pv-lane pv-lane-direct">
        <div className="pv-lane-text">
          <h3 className="text-xl font-bold text-white">Paid in full, fee on your balance</h3>
          <p className="text-sm text-amber-200/90">
            <Link href="/networks/bitcoin" className="hover:underline">Bitcoin</Link>,{" "}
            <Link href="/networks/litecoin" className="hover:underline">Litecoin</Link>,{" "}
            <Link href="/networks/dogecoin" className="hover:underline">Dogecoin</Link> and{" "}
            <Link href="/networks/tron" className="hover:underline">TRON</Link>, plus{" "}
            <Link href="/accept/eth" className="hover:underline">ETH</Link>,{" "}
            <Link href="/accept/pol" className="hover:underline">POL</Link> and{" "}
            <Link href="/accept/bnb" className="hover:underline">BNB</Link> sent as native coins.
          </p>
          <p className="text-sm text-slate-300 leading-relaxed">
            An ordinary wallet can&apos;t split one Bitcoin, Litecoin, Dogecoin or TRON payment between
            two recipients, so the whole amount goes to you and Payvify adds its {amounts.feePct}% to your
            fee balance. When the balance reaches {amounts.limit}, these payment methods pause until you pay
            it from your dashboard in USDC or USDT. USDC and USDT through the router, and every Solana
            payment, keep working the whole time.
          </p>
        </div>
        <div className="pv-lane-figure">
          <DirectHorizontal a={amounts} coin="BTC" idPrefix="home" />
          <DirectVertical a={amounts} coin="BTC" idPrefix="home" />
        </div>
      </div>
    </section>
  );
}
