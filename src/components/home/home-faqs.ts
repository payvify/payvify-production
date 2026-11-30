import {
  applySettingsTextDeep,
  resolveSettingsTextValues,
  type SettingsTextValues,
} from "@/lib/settings-text";

export interface HomeFaq {
  question: string;
  answer: string;
}

/**
 * The confirmations the EVM networks wait for, as the FAQ states them: "2 or
 * 3 blocks" while Base and Arbitrum One wait for 2 and Polygon and BNB Smart
 * Chain for 3, "2 blocks" when all wait for 2, "2, 3 or 5 blocks" and so on.
 */
export function evmBlocksPhrase(settingsText: SettingsTextValues): string {
  const c = resolveSettingsTextValues(settingsText).confirmations;
  const counts = [...new Set([c.base, c.polygon, c.arbitrum, c.bsc])].sort((a, b) => a - b);
  const last = counts[counts.length - 1];
  const list = counts.length > 1 ? `${counts.slice(0, -1).join(", ")} or ${last}` : String(last);
  return `${list} ${last === 1 ? "block" : "blocks"}`;
}

/** What the fee comes to on a $1 test payment: "half a cent" at 0.5%. */
export function feeOnOneDollarPhrase(feePercent: number): string {
  // A fee of p% on $1 is p cents.
  const cents = Number(feePercent.toFixed(2));
  if (!(cents > 0)) return "nothing";
  if (cents === 0.5) return "half a cent";
  if (cents < 1) return "under a cent";
  if (cents === 1) return "one cent";
  return `${cents} cents`;
}

/**
 * The homepage FAQs, shown in the accordion and in the FAQPage structured
 * data. The fee is the rate configured right now (`feePercent`); the fee
 * balance limit, the white-label terms and the confirmations are settings
 * tokens ({{fee_limit}}, {{wl_surcharge}}, {{blocks:bitcoin}}, ...) replaced
 * with the values set in the super admin (`settingsText`, from
 * getSettingsTextValues), so all of them follow a change without a deploy.
 */
export function buildHomeFaqs(feePercent: number, settingsText: SettingsTextValues): HomeFaq[] {
  const fee = Number(feePercent.toFixed(2));
  const net = Number((100 - feePercent).toFixed(2));
  const faqs: HomeFaq[] = [
    {
      question: "How does Payvify process payments without ever holding merchant funds?",
      answer: `Customers pay from their own wallet straight to your payout address. On Base, Polygon, Arbitrum One and BNB Chain, USDC and USDT pass through PayvifyRouter, a contract that sends ${net}% to you and ${fee}% to Payvify in the same transaction. On Solana the checkout builds one transaction that carries both transfers. On Bitcoin, Litecoin, Dogecoin and TRON the whole payment goes to your address and the ${fee}% is added to your fee balance. At no point does a Payvify account hold your money.`,
    },
    {
      question: "Which payment methods can my customers use?",
      answer: "USDC, USDT, EURC, SOL, BTC, ETH, POL, BNB, LTC, DOGE and TRX, across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON. You turn on the networks you want and add a payout address for each; your customer chooses from those on the payment page.",
    },
    {
      question: "How does Payvify collect its fee on Bitcoin, Litecoin, Dogecoin and TRON?",
      answer: `An ordinary wallet can't split one payment on these networks between two recipients, so the whole payment goes to you and the ${fee}% is added to your fee balance, which your dashboard shows at all times. When it reaches {{fee_limit}}, payments on these networks, and ETH, POL and BNB sent as native coins, pause until you pay the balance in USDC or USDT. They turn back on as soon as that payment confirms.`,
    },
    {
      question: "When does a payment count as paid?",
      answer: `Only once it is final on its network: by default ${evmBlocksPhrase(settingsText)} on the EVM networks, a confirmed transaction on Solana, {{blocks:bitcoin}} on Bitcoin, {{confirmations:litecoin}} on Litecoin, {{confirmations:dogecoin}} on Dogecoin and a solidified block on TRON. Payvify also checks the token contract, the exact amount and the receiving address, and refuses a transaction already used for another invoice. Only then does it send the invoice.paid webhook.`,
    },
    {
      question: "Can Payvify increase its platform fee above 5% in the future?",
      answer: "Not on the router. PayvifyRouter.sol has a constant MAX_FEE_BPS = 500 (5.00%) compiled into its bytecode, and any attempt to set a higher fee reverts on-chain.",
    },
    {
      question: "Do customers or merchants need to pass KYC or open custodial accounts?",
      answer: "No. Payvify is non-custodial software that never takes possession of funds, so merchants sign up in about a minute with a payout wallet and a Personal Access Key, without uploading documents. Payout addresses and paying wallets on every supported network are screened automatically against public sanctions and exploit lists. Merchants remain responsible for the rules that apply to their own business.",
    },
    {
      question: "Can I show my own brand on the payment page?",
      answer: "Yes. White-label checkout shows your store name, logo and colour instead of Payvify's branding and removes Payvify's ads from the page. It adds {{wl_surcharge}} per payment on top of the standard fee until the store has settled {{wl_free_threshold}}, and is free from then on.",
    },
    {
      question: "How do I test before taking customer payments?",
      answer: `With a small real payment. Create a $1 invoice and pay it yourself with USDC on Base or Solana, where the network fee is under a cent and the ${fee}% fee is ${feeOnOneDollarPhrase(fee)}. The payment page, the on-chain checks and the signed webhook behave exactly as they will for your customers.`,
    },
  ];
  return applySettingsTextDeep(faqs, settingsText);
}
