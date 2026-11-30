import React from "react";
import { Store } from "lucide-react";
import {
  formatUsd,
  formatUtc,
  isFeeLimitKnown,
  networkLabel,
  type MerchantDetail,
  type MerchantDetailStore,
  type PaymentMethodView,
} from "@/lib/admin-merchant-detail";
import { ConfirmActionButton } from "../ConfirmActionButton";
import { CopyButton } from "../CopyButton";
import { EmptyState, ExternalA, Fact, Pill, SectionCard, SectionError, TableFrame } from "../ui";
import { PAYMENT_METHOD_FEE, SETTLEMENT_MODE_LABELS, paymentMethodStatus } from "../labels";

export function StoresSection({ detail }: { detail: MerchantDetail }) {
  const feeLimitKnown = isFeeLimitKnown(detail);
  return (
    <SectionCard
      id="section-stores"
      title={`Stores (${detail.stores.length})`}
      icon={Store}
      data-tour="admin-merchant-stores"
      description="Configuration, payout addresses with validity and AML screening, white-label state and what each store can be paid with right now."
    >
      {detail.sectionErrors.includes("stores") ? <SectionError what="Per-store volumes" /> : null}
      {detail.stores.length === 0 ? (
        <EmptyState>This account has no store yet. A store is created with the first payout wallet.</EmptyState>
      ) : (
        <div className="space-y-5">
          {detail.stores.map((store) => (
            <StoreCard
              key={store.id}
              store={store}
              userId={detail.account.id}
              platform={detail.platform}
              feeBalanceAtLimit={feeLimitKnown && detail.kpis.feeBalanceAtLimit}
              feeLimitKnown={feeLimitKnown}
            />
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function limitsText(method: PaymentMethodView, platform: MerchantDetail["platform"]): string | null {
  const min = method.minUsd;
  const max = method.maxUsd;
  if (min === null || max === null) return null;
  if (min === platform.minInvoiceUsd && max === platform.maxInvoiceUsd) return null;
  return `${formatUsd(min)} to ${formatUsd(max, 0)}`;
}

function StoreCard({
  store,
  userId,
  platform,
  feeBalanceAtLimit,
  feeLimitKnown = true,
}: {
  store: MerchantDetailStore;
  userId: string;
  platform: MerchantDetail["platform"];
  feeBalanceAtLimit: boolean;
  /** False when the account's own fee balance limit could not be read. */
  feeLimitKnown?: boolean;
}) {
  const titleId = `store-${store.id}-title`;
  const endpoint = { kind: "merchant" as const, userId };
  const wl = store.whiteLabel;

  const methodsByNetwork = new Map<string, PaymentMethodView[]>();
  for (const method of store.paymentMethods ?? []) {
    const list = methodsByNetwork.get(method.network) ?? [];
    list.push(method);
    methodsByNetwork.set(method.network, list);
  }

  return (
    <article aria-labelledby={titleId} className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-4 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h3 id={titleId} className="text-sm font-bold text-white break-words">
            {store.name}
          </h3>
          <p className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 break-all">
            {store.id}
            <CopyButton value={store.id} label="Copy store id" />
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Pill tone="muted">{SETTLEMENT_MODE_LABELS[store.defaultSettlementMode] ?? store.defaultSettlementMode}</Pill>
            <Pill tone={store.allowDirectSettlement ? "warn" : "muted"}>
              {store.allowDirectSettlement ? "Direct EVM settlement allowed" : "Direct EVM settlement not allowed"}
            </Pill>
            {wl?.enabled ? (
              <Pill tone={wl.active ? "info" : "bad"}>{wl.active ? "White-label on" : "White-label paused"}</Pill>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConfirmActionButton
            label="Rotate API key"
            icon="key"
            tone="danger"
            title={`Replace the API key of "${store.name}"?`}
            description={[
              "A new API key is generated and the current key stops working immediately. Plugins and server code that use it get an authentication error until they are updated.",
              "Payvify does not show the new key here. The merchant copies it from their dashboard (Developers) and puts it in their integration; tell them before or right after you do this.",
            ]}
            confirmLabel="Rotate API key"
            endpoint={endpoint}
            body={{ action: "rotate_api_key", store_id: store.id }}
            reason="required"
            successMessage={`New API key created for "${store.name}". The merchant must copy it from their dashboard.`}
          />
          <ConfirmActionButton
            label="Rotate webhook secret"
            icon="refresh"
            tone="danger"
            title={`Replace the webhook signing secret of "${store.name}"?`}
            description={[
              "A new signing secret is generated and every webhook from now on is signed with it. The merchant's server rejects them as forged until it is updated with the new secret, so orders stop updating; payments themselves are not affected.",
              "Payvify does not show the new secret here. The merchant copies it from their dashboard (Developers).",
            ]}
            confirmLabel="Rotate secret"
            endpoint={endpoint}
            body={{ action: "rotate_webhook_secret", store_id: store.id }}
            reason="required"
            successMessage={`New webhook secret created for "${store.name}". The merchant must update their server.`}
          />
          <ConfirmActionButton
            label={store.allowDirectSettlement ? "Turn off direct settlement" : "Allow direct settlement"}
            icon={store.allowDirectSettlement ? "toggleOff" : "toggleOn"}
            tone="warning"
            title={
              store.allowDirectSettlement
                ? `Require the router again for "${store.name}"?`
                : `Allow direct EVM settlement for "${store.name}"?`
            }
            description={
              store.allowDirectSettlement
                ? [
                    "The store can no longer choose direct transfers: its USDC and USDT payments on EVM networks use the router, which takes the fee on-chain, wherever a router is set up. If the store is set to direct transfers it is moved back to automatic.",
                  ]
                : [
                    "The store may then choose direct transfers on EVM networks: customers pay the merchant's wallet without the router, and the platform fee on those payments goes on the fee balance.",
                    "Direct rails pause while the fee balance is at its limit, until the merchant pays it.",
                  ]
            }
            confirmLabel={store.allowDirectSettlement ? "Require router" : "Allow direct settlement"}
            endpoint={{ kind: "fees", method: "PATCH" }}
            body={{ merchant_id: store.id, allow_direct_settlement: !store.allowDirectSettlement }}
            reason="optional"
            successMessage={
              store.allowDirectSettlement
                ? `Direct settlement turned off for "${store.name}".`
                : `Direct settlement allowed for "${store.name}".`
            }
          />
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Fact label="Created">{formatUtc(store.createdAt) || "Unknown"}</Fact>
        <Fact label="Last changed">{formatUtc(store.updatedAt) || "Unknown"}</Fact>
        <Fact label="Website">
          {store.websiteUrl && /^https?:\/\//i.test(store.websiteUrl) ? (
            <ExternalA href={store.websiteUrl} className="break-all">
              {store.websiteUrl}
            </ExternalA>
          ) : (
            store.websiteUrl || "Not set"
          )}
        </Fact>
        <Fact label="Callback URL">
          {store.callbackUrl ? <span className="font-mono break-all">{store.callbackUrl}</span> : "Not set (no webhooks)"}
        </Fact>
        <Fact label="API key">
          <span className="font-mono">{store.apiKeyPrefix || "None"}</span>
        </Fact>
        <Fact label="Settled volume">
          {formatUsd(store.settledUsd)} from {store.paidCount.toLocaleString("en-US")} paid
        </Fact>
        <Fact label="Invoices">{store.invoiceCount.toLocaleString("en-US")}</Fact>
        <Fact label="Last invoice">{formatUtc(store.lastInvoiceAt) || "None"}</Fact>
      </dl>

      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-200">Payout addresses</h4>
        <TableFrame label={`Payout addresses of ${store.name}`}>
          <thead>
            <tr>
              <th scope="col">Network</th>
              <th scope="col">Address</th>
              <th scope="col">Check</th>
              <th scope="col">AML list</th>
            </tr>
          </thead>
          <tbody>
            {store.payoutAddresses.map((p) => (
              <tr key={p.field}>
                <th scope="row" className="whitespace-normal">
                  {p.label}
                </th>
                <td data-label="Address" className="font-mono break-all">
                  {p.address ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {p.explorerUrl ? <ExternalA href={p.explorerUrl}>{p.address}</ExternalA> : <span>{p.address}</span>}
                      <CopyButton value={p.address} label={`Copy ${p.label} address`} />
                    </span>
                  ) : (
                    <span className="text-slate-600">Not set</span>
                  )}
                </td>
                <td data-label="Check">
                  {p.state === "valid" ? (
                    <Pill tone="good">Valid</Pill>
                  ) : p.state === "invalid" ? (
                    <Pill tone="bad">Invalid</Pill>
                  ) : (
                    <Pill tone="muted">Not set</Pill>
                  )}
                </td>
                <td data-label="AML list">
                  {p.aml.length === 0 ? (
                    p.address ? (
                      <span className="text-slate-500">Not listed</span>
                    ) : (
                      <span className="text-slate-600">-</span>
                    )
                  ) : (
                    <span className="flex flex-col gap-1">
                      {p.aml.map((hit) => (
                        <Pill key={`${hit.address}-${hit.chainScope}`} tone={hit.active ? "bad" : "warn"}>
                          {hit.riskCategory} ({hit.chainScope}
                          {hit.active ? "" : ", inactive entry"})
                        </Pill>
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-200">White-label checkout</h4>
        {wl === null ? (
          <SectionError what="The white-label state" />
        ) : !wl.enabled ? (
          <p className="text-xs text-slate-400">Off: the checkout shows Payvify&apos;s branding.</p>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Fact label="State">
              {wl.active
                ? "Showing the store's branding"
                : wl.suspended
                  ? "Paused: the fee balance is at its limit"
                  : "Off"}
            </Fact>
            <Fact label="Brand name">{wl.brandName || "Not set (store name is used)"}</Fact>
            <Fact label="Support email">{wl.supportEmail || "Not set"}</Fact>
            <Fact label="Accent colour">
              {wl.accentColor ? (
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <span
                    aria-hidden="true"
                    className="inline-block w-3.5 h-3.5 rounded border border-slate-600"
                    style={{ backgroundColor: wl.accentColor }}
                  />
                  {wl.accentColor}
                </span>
              ) : (
                "Default"
              )}
            </Fact>
            <Fact label="Logo">
              {wl.logoUrl ? (
                // A small uploaded WebP served by /media; next/image adds nothing here.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={wl.logoUrl} alt={`Logo of ${store.name}`} className="h-8 w-auto max-w-[10rem] rounded bg-white/5 object-contain" />
              ) : (
                "None"
              )}
            </Fact>
            <Fact label="Settled volume">
              {formatUsd(wl.settledVolumeUsd)} of {formatUsd(wl.thresholdUsd, 0)} for the free tier
            </Fact>
            <Fact label="Surcharge now">
              {wl.freeTierUnlocked ? "None (free tier reached)" : `${wl.surchargePercent}% per paid invoice`}
            </Fact>
          </dl>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-200">Payment methods right now</h4>
        {store.paymentMethods === null ? (
          <SectionError what="The payment methods" />
        ) : (
          <>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              The same list the merchant sees. Platform fee {platform.feePercent}%. Limits are shown where a coin
              differs from the global {formatUsd(platform.minInvoiceUsd)} to {formatUsd(platform.maxInvoiceUsd, 0)}.
              {!feeLimitKnown
                ? " This account's fee balance limit could not be read, so these statuses leave the fee balance out: rails whose fee goes on the balance may be paused."
                : feeBalanceAtLimit
                  ? " The fee balance is at its limit, so rails whose fee goes on the balance are paused."
                  : ""}
            </p>
            <TableFrame label={`Payment methods of ${store.name}`}>
              <thead>
                <tr>
                  <th scope="col">Network</th>
                  <th scope="col">Coins</th>
                </tr>
              </thead>
              <tbody>
                {[...methodsByNetwork.entries()].map(([network, methods]) => (
                  <tr key={network}>
                    <th scope="row">{methods[0]?.networkName || networkLabel(network)}</th>
                    <td data-label="Coins">
                      <ul className="flex flex-wrap gap-2">
                        {methods.map((m) => {
                          const status = paymentMethodStatus(m.status);
                          const limits = limitsText(m, platform);
                          return (
                            <li
                              key={`${m.network}-${m.currency}`}
                              className="px-2.5 py-1.5 rounded-lg bg-carbon-900 border border-slate-800 space-y-1 min-w-[9rem]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-white">{m.currency}</span>
                                <span className="text-[10px] text-slate-500">{m.tokenStandard}</span>
                              </div>
                              <Pill tone={status.tone}>{status.label}</Pill>
                              <div className="text-[10px] text-slate-400">
                                Fee: {PAYMENT_METHOD_FEE[m.fee] ?? m.fee}
                                {m.feePercent !== null && m.fee !== "none" ? ` (${m.feePercent}%)` : ""}
                              </div>
                              {limits ? <div className="text-[10px] text-amber-300">Limits {limits}</div> : null}
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          </>
        )}
      </div>
    </article>
  );
}
