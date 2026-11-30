import React from "react";
import Link from "next/link";

const CONTROLS: Array<{ control: string; prevents: string; where: string }> = [
  {
    control: "Payments go to your address, not ours",
    prevents: "A breach, freeze or insolvency at Payvify taking your money with it",
    where: "Every network",
  },
  {
    control: "Address format and checksum checks",
    prevents: "A mistyped payout address quietly receiving your customers' payments",
    where: "Every payout address, on every network",
  },
  {
    control: "One-time code to change a payout wallet",
    prevents: "Someone with your password redirecting payments to their wallet",
    where: "Accounts with two-factor authentication",
  },
  {
    control: "Exact amount, token and transaction checks",
    prevents: "Underpayments, lookalike tokens and one transaction paying two invoices",
    where: "Every invoice",
  },
  {
    control: "Final-block rules",
    prevents: "Counting a payment that a chain reorganisation could undo",
    where: "Confirmations per network; solidified blocks on TRON",
  },
  {
    control: "Sanctions and exploit screening",
    prevents: "Accepting funds from listed or known-exploit addresses",
    where: "Payout addresses and paying wallets",
  },
  {
    control: "HMAC-SHA256 signed webhooks",
    prevents: "A forged payment notification reaching your order system",
    where: "Every webhook delivery",
  },
  {
    control: "AES-256-GCM encryption at rest",
    prevents: "API keys and webhook secrets being readable from a database copy",
    where: "Stored secrets",
  },
  {
    control: "Fee cap written into the contract",
    prevents: "The router fee ever exceeding 5%",
    where: "PayvifyRouter on each EVM network",
  },
];

/** The protections, stated as what each one stops. */
export function SecurityControls() {
  return (
    <section aria-labelledby="security-heading" className="cv-auto scroll-mt-24 space-y-8">
      <div className="max-w-3xl">
        <h2 id="security-heading" className="pv-h2">
          Security that doesn&apos;t ask you to trust us with funds
        </h2>
        <p className="pv-lead">
          Payvify never holds your money, so there is no balance to steal or freeze. The controls below
          protect what is left: where payments go and what your systems are told.
        </p>
      </div>

      <div tabIndex={0} role="region" aria-labelledby="security-heading" className="table-wrapper">
        <table className="responsive-stack">
          <thead>
            <tr>
              <th scope="col">Control</th>
              <th scope="col">What it prevents</th>
              <th scope="col">Where it applies</th>
            </tr>
          </thead>
          <tbody>
            {CONTROLS.map((row) => (
              <tr key={row.control}>
                <th scope="row">{row.control}</th>
                <td data-label="Prevents">{row.prevents}</td>
                <td data-label="Applies to">
                  <span className="text-slate-300">{row.where}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-sm text-slate-400 max-w-3xl leading-relaxed">
        The PayvifyRouter source can be read on each network&apos;s block explorer. It has not yet had a
        third-party audit; the{" "}
        <Link href="/security" className="text-emerald-300 hover:underline">
          security page
        </Link>{" "}
        explains the threat model, what the contract owner can and cannot change, and how to report a
        vulnerability.
      </p>
    </section>
  );
}
