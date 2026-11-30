import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DICTIONARIES, type SupportedLocale } from "../src/i18n";
import { renderSettingsDictionary } from "../src/i18n/server";
import { LEGAL_BUNDLES } from "../src/lib/legal";
import { renderSettingsLegalBundle } from "../src/lib/legal/server";
import { GLOSSARY_TERMS } from "../src/lib/glossary-data";
import { buildPageMetadata, buildSchemaGraph } from "../src/lib/schema";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  findSettingsTokens,
  hasSettingsTokens,
  type ResolvedSettingsTextValues,
} from "../src/lib/settings-text";
import { buildHomeFaqs, evmBlocksPhrase, feeOnOneDollarPhrase } from "../src/components/home/home-faqs";
import { PaymentJourney } from "../src/components/home/PaymentJourney";
import { SettlementReceipt } from "../src/components/home/SettlementReceipt";
import { AffiliateEarningsCalculator } from "../src/components/AffiliateEarningsCalculator";
import { AdSlotClient } from "../src/components/AdSlotClient";
import { SettingsTextProvider } from "../src/components/SettingsTextProvider";
import { buildAffiliateFaqs, partnerRateOfVolume } from "../src/app/affiliates/affiliate-faqs";
import {
  ACCEPT_PAGE_LLMS_TEXT,
  buildAcceptLlmsLines,
  litecoinWaitPhrase,
  wooCommerceSolutionSummary,
} from "../src/app/llms.txt/llms-content";

// Pure: nothing here reads the database. Pages that do are checked on their
// source at the end.

const ROOT = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");
const W = WRITTEN_SETTINGS_TEXT_VALUES;

// The non-default set of tests/settings-text.test.ts (fee 0.75%, white-label
// 0.3% free from $15,000, affiliate 25% with a $50 minimum, Dogecoin waiting
// for 10 blocks and switched off: 8 networks, 10 coins, 21 pairs).
const OTHER: ResolvedSettingsTextValues = {
  feeLimitUsd: 150,
  feePercent: 0.75,
  whitelabelSurchargePercent: 0.3,
  whitelabelFreeThresholdUsd: 15000,
  invoiceExpiryMinutes: 45,
  minInvoiceUsd: 1,
  maxInvoiceUsd: 250000,
  affiliateSharePercent: 25,
  affiliateMinPayoutUsd: 50,
  networkCount: 8,
  coinCount: 10,
  railCount: 21,
  confirmations: { base: 2, polygon: 3, arbitrum: 2, bsc: 3, solana: 1, bitcoin: 1, litecoin: 2, dogecoin: 10, tron: 1 },
  enabledRails: W.enabledRails.filter((key) => key !== "dogecoin:DOGE"),
};

/** The value at a dotted key path ("affiliates.heroTitle"). */
function at(data: unknown, path: string): string {
  let cur: unknown = data;
  for (const key of path.split(".")) cur = (cur as Record<string, unknown>)[key];
  assert.equal(typeof cur, "string", path);
  return cur as string;
}

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

// ---------------------------------------------------------------------------
// Dictionaries

/** Every dictionary string that quotes a setting, as written before the tokens. */
const DICTIONARY_ORIGINALS: Record<SupportedLocale, Record<string, string>> = {
  en: {
    "hero.title": "Accept USDC, USDT, SOL & BTC Globally with Zero Custody and 0.5% Routing",
    "homeBento.custodyDesc":
      "PayvifyRouter.sol routes 99.5% of gross stablecoins directly into your 0x hardware or multisig treasury and 0.5% to the protocol in one atomic EVM transaction.",
    "calculator.heading": "Interactive 0.5% Fee & Cross-Border Savings Comparator",
    "calculator.subheading":
      "Adjust your monthly payment volume via slider or direct input to compare Payvify 0.5% atomic routing against 2.9% + $0.30 card processors and ~4.5% international wire gateways.",
    "calculator.payvifyLabel": "Payvify Non-Custodial Router (0.5%)",
    "dashboard.onboardingDesc":
      "Both modes share the exact same wallets, invoices, and 0.5% non-custodial router. Switch in 1 click anytime.",
    "blogHub.subheading":
      "Answer-first financial benchmarks and architectural analyses comparing global card interchange, FX spreads, and SWIFT wires against 0.5% Layer-2 stablecoin settlement.",
    "affiliates.dashboardTab": "Affiliates (20%)",
    "affiliates.panelSubheading":
      "Earn a recurring 20% share of Payvify's protocol routing fee on every settled invoice across EVM Layer-2s, Solana, and Bitcoin—paid directly to your wallet starting at $10.00.",
    "affiliates.payoutSettingsDesc":
      "Configure your preferred network and self-custody wallet to receive USDC or USDT once your unified balance reaches $10.00.",
    "affiliates.heroBadge": "Non-Custodial Partner Program · 20% Recurring Protocol Fee Share",
    "affiliates.heroTitle": "Payvify Affiliate Program: Earn 20% Recurring Revenue Share in USDC & USDT",
    "affiliates.heroSubtitle":
      "Refer SaaS founders, WooCommerce stores, agencies, and freelancers to Payvify. Earn 20% of protocol fees across EVM Layer-2s, Solana, and Bitcoin with a unified $10.00 payout threshold and zero custody lockups.",
    "footer.affiliatesLink": "Affiliate Program (20%)",
  },
  de: {
    "hero.title": "USDC, USDT, SOL & BTC Weltweit Akzeptieren ohne Verwahrung bei 0,5% Gebühr",
    "homeBento.custodyDesc":
      "PayvifyRouter.sol leitet 99,5 % direkt in Ihre 0x Hardware- oder Multisig-Wallet und 0,5 % an das Protokoll in einer atomaren EVM-Transaktion.",
    "calculator.heading": "Interaktiver 0,5% Gebühren- & Auslandszahlungs-Vergleich",
    "calculator.subheading":
      "Passen Sie Ihr Monatsvolumen per Schieberegler oder Direkteingabe an und vergleichen Sie Payvify (0,5%) mit Kartenanbietern (2,9% + 0,30$) und Auslandsüberweisungen (~4,5%).",
    "calculator.payvifyLabel": "Payvify Non-Custodial Router (0,5%)",
    "dashboard.onboardingDesc":
      "Beide Modi nutzen dieselben Wallets, Rechnungen und den 0,5%-Router. Jederzeit mit 1 Klick wechselbar.",
    "blogHub.subheading":
      "Fundierte Kostenanalysen zu versteckten Kartengebühren, FX-Spreads und SWIFT-Überweisungen im Vergleich zum 0,5 % Layer-2-Stablecoin-Settlement.",
    "affiliates.dashboardTab": "Partnerprogramm (20%)",
    "affiliates.panelSubheading":
      "Verdienen Sie dauerhaft 20 % der Payvify-Protokollgebühr an jeder bezahlten Rechnung Ihrer geworbenen Händler auf EVM, Solana und Bitcoin — direkt auszahlbar ab 10,00 $.",
    "affiliates.payoutSettingsDesc":
      "Wählen Sie Netzwerk und Zieladresse für direkte USDC- oder USDT-Auszahlungen ab 10,00 $ Guthaben.",
    "affiliates.heroBadge": "Non-Custodial Partnerprogramm · 20 % Wiederkehrende Beteiligung",
    "affiliates.heroTitle": "Payvify Partnerprogramm: 20 % Wiederkehrende Umsatzbeteiligung in USDC & USDT",
    "affiliates.heroSubtitle":
      "Empfehlen Sie Payvify an SaaS-Unternehmen, WooCommerce-Shops, Agenturen und Freelancer. Erhalten Sie 20 % der Protokollgebühren über EVM Layer-2, Solana und Bitcoin ab nur 10 $ Auszahlungsgrenze.",
    "footer.affiliatesLink": "Partnerprogramm (20%)",
  },
  es: {
    "hero.title": "Acepte USDC, USDT, SOL y BTC Globalmente sin Custodia y con 0.5% Fijo",
    "homeBento.custodyDesc":
      "PayvifyRouter.sol envía el 99.5% directamente a su billetera 0x hardware o multifirma y el 0.5% al protocolo en una sola transacción EVM.",
    "calculator.heading": "Comparador Interactivo de Comisión 0.5% y Ahorro Internacional",
    "calculator.subheading":
      "Ajuste su volumen mensual con el control deslizante o entrada directa para comparar Payvify (0.5%) frente a procesadores de tarjetas (2.9% + $0.30) y transferencias internacionales (~4.5%).",
    "calculator.payvifyLabel": "Router No Custodial Payvify (0.5%)",
    "dashboard.onboardingDesc":
      "Ambos modos comparten las mismas billeteras, facturas y router no custodial del 0.5%. Cambie en 1 clic cuando quiera.",
    "blogHub.subheading":
      "Análisis financieros y arquitectónicos que comparan comisiones ocultas de tarjetas, márgenes FX y giros SWIFT frente a liquidación Layer-2 al 0.5%.",
    "affiliates.dashboardTab": "Afiliados (20%)",
    "affiliates.panelSubheading":
      "Gane el 20% recurrente de la comisión de protocolo de Payvify en cada factura liquidada por sus comerciantes referidos en EVM, Solana y Bitcoin—pagado directo a su billetera desde $10.00.",
    "affiliates.payoutSettingsDesc":
      "Configure su red y dirección no custodial para recibir pagos en USDC o USDT al superar los $10.00 USD.",
    "affiliates.heroBadge": "Programa de Socios No Custodial · 20% de Participación Recurrente",
    "affiliates.heroTitle": "Programa de Afiliados Payvify: Gane 20% Recurrente en USDC y USDT",
    "affiliates.heroSubtitle":
      "Recomiende Payvify a plataformas SaaS, tiendas WooCommerce, agencias y freelancers. Reciba el 20% de las comisiones en EVM Layer-2, Solana y Bitcoin con un umbral unificado de solo $10.",
    "footer.affiliatesLink": "Programa de Afiliados (20%)",
  },
  fr: {
    "hero.title": "Acceptez USDC, USDT, SOL et BTC dans le Monde Entier avec 0.5% de Frais",
    "homeBento.custodyDesc":
      "PayvifyRouter.sol achemine 99,5 % directement vers votre trésorerie 0x hardware ou multisig et 0,5 % au protocole en une transaction atomique.",
    "calculator.heading": "Comparateur Interactif de Frais 0.5% et d'Économies",
    "calculator.subheading":
      "Ajustez votre volume mensuel via le curseur ou la saisie directe pour comparer Payvify (0.5%) aux processeurs cartes (2.9% + 0.30$) et aux virements internationaux (~4.5%).",
    "calculator.payvifyLabel": "Routeur Non-Custodial Payvify (0.5%)",
    "dashboard.onboardingDesc":
      "Les deux modes partagent les mêmes portefeuilles, factures et routeur 0.5%. Basculez en 1 clic à tout moment.",
    "blogHub.subheading":
      "Analyses financières comparant les frais cachés des cartes, les spreads FX et les virements SWIFT au règlement stablecoin Layer-2 à 0,5 %.",
    "affiliates.dashboardTab": "Affiliation (20%)",
    "affiliates.panelSubheading":
      "Percevez 20 % récurrents des frais de protocole Payvify sur chaque facture réglée par vos marchands affiliés sur EVM, Solana et Bitcoin — versés directement dès 10,00 $.",
    "affiliates.payoutSettingsDesc":
      "Choisissez votre réseau et adresse non-custodiale pour recevoir vos versements USDC ou USDT dès 10,00 $.",
    "affiliates.heroBadge": "Programme Partenaire Non-Custodial · 20 % de Revenu Récurrent",
    "affiliates.heroTitle": "Programme d'Affiliation Payvify : Gagnez 20 % Récurrents en USDC & USDT",
    "affiliates.heroSubtitle":
      "Recommandez Payvify aux éditeurs SaaS, boutiques WooCommerce, agences et freelances. Touchez 20 % des frais de protocole sur EVM Layer-2, Solana et Bitcoin avec un seuil unifié de 10 $.",
    "footer.affiliatesLink": "Programme d'Affiliation (20%)",
  },
  ru: {
    "hero.title": "Принимайте USDC, USDT, SOL и BTC по всему миру без посредников под 0.5%",
    "homeBento.custodyDesc":
      "PayvifyRouter.sol направляет 99.5% суммы напрямую на ваш аппаратный или мультисиг 0x-кошелек и 0.5% протоколу в одной атомарной транзакции.",
    "calculator.heading": "Интерактивный Компаратор Комиссии 0.5% и Экономии",
    "calculator.subheading":
      "Измените ежемесячный оборот ползунком или введите сумму вручную, чтобы сравнить Payvify (0.5%) с карточным эквайрингом (2.9% + $0.30) и международными SWIFT-шлюзами (~4.5%).",
    "calculator.payvifyLabel": "Некастодиальный роутер Payvify (0.5%)",
    "dashboard.onboardingDesc":
      "Оба режима используют единую базу счетов, кошельков и смарт-роутер 0.5%. Переключайтесь в 1 клик в любое время.",
    "blogHub.subheading":
      "Аналитические разборы и финансовые расчеты: скрытые комиссии карт, FX-спреды и SWIFT против расчетов в стейблкоинах Layer-2 под 0.5%.",
    "affiliates.dashboardTab": "Партнерская программа (20%)",
    "affiliates.panelSubheading":
      "Получайте 20% от комиссии протокола Payvify с каждого оплаченного инвойса приглашенных мерчантов в сетях EVM, Solana и Bitcoin — с выплатой напрямую на ваш кошелек от $10.00.",
    "affiliates.payoutSettingsDesc":
      "Выберите сеть и укажите ваш некастодиальный адрес для получения USDC или USDT при достижении порога $10.00.",
    "affiliates.heroBadge": "Некастодиальная партнерская программа · 20% от комиссии протокола",
    "affiliates.heroTitle": "Партнерская программа Payvify: Зарабатывайте 20% в USDC и USDT",
    "affiliates.heroSubtitle":
      "Рекомендуйте Payvify SaaS-проектам, магазинам WooCommerce, агентствам и фрилансерам. Получайте регулярную долю от каждого расчета в сетях EVM Layer-2, Solana и Bitcoin с единым порогом выплаты $10.",
    "affiliates.calcSubheading":
      "Оцените ваш ежемесячный и годовой доход в USDC при стандартной доле 20% от протокольной комиссии 0.50%.",
    "footer.affiliatesLink": "Партнерская программа (20%)",
  },
};

/** Every string of a dictionary, with its key path. */
function strings(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

test("dictionaries: every string with a token renders back to its original text at the WRITTEN values", () => {
  for (const locale of Object.keys(DICTIONARIES) as SupportedLocale[]) {
    const withTokens = strings(DICTIONARIES[locale]).filter(([, text]) => hasSettingsTokens(text));
    // Exactly the strings listed above carry tokens, and nothing else changed.
    assert.deepEqual(withTokens.map(([key]) => key).sort(), Object.keys(DICTIONARY_ORIGINALS[locale]).sort(), locale);
    const rendered = renderSettingsDictionary(locale, W);
    for (const [key, original] of Object.entries(DICTIONARY_ORIGINALS[locale])) {
      assert.equal(at(rendered, key), original, `${locale} ${key}`);
    }
    assert.deepEqual(findSettingsTokens(JSON.stringify(rendered)), [], locale);
  }
});

test("dictionaries: other values show in each language's own number format", () => {
  const de = renderSettingsDictionary("de", OTHER);
  assert.equal(at(de, "hero.title"), "USDC, USDT, SOL & BTC Weltweit Akzeptieren ohne Verwahrung bei 0,75% Gebühr");
  assert.match(at(de, "homeBento.custodyDesc"), /leitet 99,25 % direkt .* und 0,75 % an das Protokoll/);
  assert.match(at(de, "dashboard.onboardingDesc"), /den 0,75%-Router\./);
  assert.match(at(de, "affiliates.panelSubheading"), /dauerhaft 25 % der Payvify-Protokollgebühr .* ab 50,00 \$\.$/);
  assert.match(at(de, "affiliates.heroSubtitle"), /Erhalten Sie 25 % der Protokollgebühren .* ab nur 50 \$ Auszahlungsgrenze\.$/);
  assert.equal(at(de, "footer.affiliatesLink"), "Partnerprogramm (25%)");
  // A share with decimals keeps the decimal comma.
  assert.equal(at(renderSettingsDictionary("de", { ...OTHER, affiliateSharePercent: 22.5 }), "footer.affiliatesLink"), "Partnerprogramm (22,5%)");

  const fr = renderSettingsDictionary("fr", OTHER);
  assert.equal(at(fr, "hero.title"), "Acceptez USDC, USDT, SOL et BTC dans le Monde Entier avec 0.75% de Frais");
  assert.match(at(fr, "homeBento.custodyDesc"), /achemine 99,25 % .* et 0,75 % au protocole/);
  assert.match(at(fr, "affiliates.heroSubtitle"), /Touchez 25 % des frais .* seuil unifié de 50 \$\.$/);
  assert.match(at(fr, "affiliates.payoutSettingsDesc"), /dès 50,00 \$\.$/);

  const es = renderSettingsDictionary("es", OTHER);
  assert.match(at(es, "affiliates.payoutSettingsDesc"), /al superar los \$50\.00 USD\.$/);
  assert.match(at(es, "affiliates.heroSubtitle"), /Reciba el 25% de las comisiones .* de solo \$50\.$/);

  const ru = renderSettingsDictionary("ru", OTHER);
  assert.match(at(ru, "affiliates.calcSubheading"), /при стандартной доле 25% от протокольной комиссии 0\.75%\.$/);
  assert.match(at(ru, "homeBento.custodyDesc"), /направляет 99\.25% суммы .* и 0\.75% протоколу/);

  const en = renderSettingsDictionary("en", OTHER);
  assert.equal(at(en, "calculator.payvifyLabel"), "Payvify Non-Custodial Router (0.75%)");
  assert.match(at(en, "affiliates.heroSubtitle"), /Earn 25% of protocol fees .* unified \$50\.00 payout threshold/);
  // Card and wire rates stay as written.
  assert.match(at(en, "calculator.subheading"), /compare Payvify 0\.75% atomic routing against 2\.9% \+ \$0\.30 card processors and ~4\.5% international/);

  for (const locale of Object.keys(DICTIONARIES)) {
    assert.deepEqual(findSettingsTokens(JSON.stringify(renderSettingsDictionary(locale, OTHER))), [], locale);
  }
});

test("dictionaries: one rendered copy per values object, a new copy when the values change", () => {
  const a = renderSettingsDictionary("en", OTHER);
  assert.equal(renderSettingsDictionary("en", OTHER), a, "the same values give the same object");
  const b = renderSettingsDictionary("en", { ...OTHER });
  assert.notEqual(b, a);
  assert.deepEqual(b, a);
  // The source dictionaries are never changed.
  assert.ok(hasSettingsTokens(DICTIONARIES.en.hero.title));
});

// ---------------------------------------------------------------------------
// Legal texts

test("the terms state the configured fee; at the WRITTEN values they read as written", () => {
  const originals: Record<SupportedLocale, [string, RegExp]> = {
    en: ["4. Protocol Routing Fee (0.5%) vs. Blockchain Gas Fees", /\(default 0\.50%, and permanently capped .*\(99\.50% at default rate\)/],
    de: ["4. Protokoll-Routing-Gebühr (0.5%) gegenüber Blockchain-Netzwerkgebühren (Gas)", /\(standardmäßig 0\.50%, .*\(99\.50% beim Standardsatz\)/],
    es: ["4. Comisión de Enrutamiento del Protocolo (0.5%) frente a Comisiones de Gas de Red", /\(0\.50% por defecto, .*\(99\.50% con la tarifa predeterminada\)/],
    fr: ["4. Frais de Routage du Protocole (0.5%) et Frais de Gaz Blockchain", /\(0\.50% par défaut, .*\(99\.50% au taux standard\)/],
    ru: ["4. Комиссия протокола маршрутизации (0.5%) и сетевые комиссии блокчейна (Gas)", /\(по умолчанию 0\.50%, .*\(99\.50% при базовой ставке\)/],
  };
  for (const [locale, [heading, paragraph]] of Object.entries(originals) as Array<[SupportedLocale, [string, RegExp]]>) {
    const section = renderSettingsLegalBundle(locale, W).terms.sections.find((s) => s.id === "section-4")!;
    assert.equal(section.heading, heading, locale);
    assert.match(section.paragraphs[0], paragraph, locale);
    // The cap is the contract's constant, not a setting.
    assert.match(section.paragraphs[0], /5\.00%/, locale);
    const other = renderSettingsLegalBundle(locale, OTHER).terms.sections.find((s) => s.id === "section-4")!;
    assert.ok(other.heading.includes("(0.75%)"), `${locale}: ${other.heading}`);
    assert.ok(other.paragraphs[0].includes("0.75%") && other.paragraphs[0].includes("99.25%"), locale);
    assert.deepEqual(findSettingsTokens(JSON.stringify(renderSettingsLegalBundle(locale, OTHER))), [], locale);
  }
});

test("only the terms quote settings: the privacy and cookie pages read the bundle as it is", () => {
  for (const [locale, bundle] of Object.entries(LEGAL_BUNDLES)) {
    assert.ok(hasSettingsTokens(JSON.stringify(bundle.terms)), `${locale}: the terms quote the fee`);
    assert.deepEqual(findSettingsTokens(JSON.stringify(bundle.privacy)), [], `${locale}: privacy`);
    assert.deepEqual(findSettingsTokens(JSON.stringify(bundle.cookies)), [], `${locale}: cookies`);
    assert.deepEqual(findSettingsTokens(JSON.stringify(bundle.ui)), [], `${locale}: ui`);
  }
  const terms = read("src", "app", "terms", "page.tsx");
  assert.equal((terms.match(/await getSettingsLegalBundle\(locale\)/g) ?? []).length, 2, "metadata and page");
  assert.doesNotMatch(terms, /getLegalBundle\(/);
});

// ---------------------------------------------------------------------------
// Home page

const HOME_ORIGINALS = {
  confirmations:
    "Only once it is final on its network: by default 2 or 3 blocks on the EVM networks, a confirmed transaction on Solana, 1 block on Bitcoin, 2 on Litecoin, 6 on Dogecoin and a solidified block on TRON. Payvify also checks the token contract, the exact amount and the receiving address, and refuses a transaction already used for another invoice. Only then does it send the invoice.paid webhook.",
  whiteLabel:
    "Yes. White-label checkout shows your store name, logo and colour instead of Payvify's branding and removes Payvify's ads from the page. It adds 0.5% per payment on top of the standard fee until the store has settled $20,000, and is free from then on.",
  test: "With a small real payment. Create a $1 invoice and pay it yourself with USDC on Base or Solana, where the network fee is under a cent and the 0.5% fee is half a cent. The payment page, the on-chain checks and the signed webhook behave exactly as they will for your customers.",
};

const faqAnswer = (faqs: Array<{ question: string; answer: string }>, start: string) =>
  faqs.find((f) => f.question.startsWith(start))!.answer;

test("home FAQs: the WRITTEN values give the original answers, other values show in them", () => {
  const written = buildHomeFaqs(0.5, W);
  assert.equal(faqAnswer(written, "When does a payment count as paid?"), HOME_ORIGINALS.confirmations);
  assert.equal(faqAnswer(written, "Can I show my own brand"), HOME_ORIGINALS.whiteLabel);
  assert.equal(faqAnswer(written, "How do I test"), HOME_ORIGINALS.test);

  const other = buildHomeFaqs(0.75, OTHER);
  assert.match(faqAnswer(other, "When does a payment count as paid?"), /by default 2 or 3 blocks on the EVM networks, .* 1 block on Bitcoin, 2 on Litecoin, 10 on Dogecoin and/);
  assert.match(faqAnswer(other, "Can I show my own brand"), /It adds 0\.3% per payment on top of the standard fee until the store has settled \$15,000, and is free/);
  assert.match(faqAnswer(other, "How do I test"), /the 0\.75% fee is under a cent\./);
  for (const faqs of [written, other]) {
    assert.deepEqual(findSettingsTokens(JSON.stringify(faqs)), []);
  }
});

test("home FAQs: the EVM confirmations and the fee on $1 are worded for any value", () => {
  assert.equal(evmBlocksPhrase(W), "2 or 3 blocks");
  assert.equal(evmBlocksPhrase({ ...W, confirmations: { ...W.confirmations, polygon: 2, bsc: 2 } }), "2 blocks");
  assert.equal(evmBlocksPhrase({ ...W, confirmations: { base: 1, polygon: 1, arbitrum: 1, bsc: 1 } }), "1 block");
  assert.equal(evmBlocksPhrase({ ...W, confirmations: { ...W.confirmations, bsc: 5 } }), "2, 3 or 5 blocks");
  assert.equal(feeOnOneDollarPhrase(0.5), "half a cent");
  assert.equal(feeOnOneDollarPhrase(0.75), "under a cent");
  assert.equal(feeOnOneDollarPhrase(1), "one cent");
  assert.equal(feeOnOneDollarPhrase(1.5), "1.5 cents");
  assert.equal(feeOnOneDollarPhrase(0), "nothing");
});

test("home: the payment steps count the coins and networks switched on", () => {
  const written = html(createElement(PaymentJourney, { settingsText: W }));
  assert.ok(written.includes("11 assets on 9 networks"), written);
  const other = html(createElement(PaymentJourney, { settingsText: OTHER }));
  assert.ok(other.includes("10 assets on 8 networks"));
  assert.deepEqual(findSettingsTokens(other), []);
});

test("home: the receipt counts the blocks Base waits for", () => {
  const written = html(createElement(SettlementReceipt, { feePercent: 0.5, baseConfirmations: 2 }));
  assert.ok(written.includes("Seen on Base, 1 of 2") && written.includes("Paid, 2 of 2 blocks"), written);
  assert.ok(html(createElement(SettlementReceipt, { feePercent: 0.5 })).includes("Paid, 2 of 2 blocks"), "2 when left out");
  assert.ok(html(createElement(SettlementReceipt, { feePercent: 0.5, baseConfirmations: 3 })).includes("Paid, 3 of 3 blocks"));
  assert.ok(html(createElement(SettlementReceipt, { feePercent: 0.5, baseConfirmations: 1 })).includes("Paid, 1 of 1 block<"));
});

// ---------------------------------------------------------------------------
// Affiliates

test("affiliate FAQs: as written at the WRITTEN values, the configured share, fee and minimum otherwise", () => {
  // The FAQs as src/app/affiliates/page.tsx wrote them before the tokens, with
  // three corrections: commissions come from all nine networks (the text said
  // six and named six), and the VIP tier is described against the default
  // share instead of a fixed "25%–30%+" that a higher default would contradict.
  assert.deepEqual(buildAffiliateFaqs(W), [
    {
      question: "How is the 20% affiliate revenue share calculated across EVM, Solana, and Bitcoin?",
      answer:
        "Payvify charges a flat 0.50% protocol routing fee on settled merchant invoices. Affiliates earn 20% of that protocol fee by default (equal to 0.10% of gross referred payment volume), normalized into USD at invoice settlement across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON.",
    },
    {
      question: "What is the minimum payout threshold and which wallets are supported?",
      answer:
        "Commissions from all 9 supported blockchains pool into a single unified USD balance with a low $10.00 minimum threshold. Partners can receive payouts in native USDC or USDT directly to any self-custodied Base, Polygon, Arbitrum, BNB Smart Chain, or Solana wallet.",
    },
    {
      question: "Do partners need to pass KYC or KYB to join the Payvify Affiliate Program?",
      answer:
        "No identity document upload is required to generate your referral link or receive on-chain stablecoin payouts. Every Payvify account automatically receives a unique PVF referral code upon registration, while payout wallet addresses are screened automatically for sanctions/exploit compliance.",
    },
    {
      question: "Are VIP revenue-share tiers available for agencies, WooCommerce developers, and creators?",
      answer:
        "Yes. High-volume technical integrators, WordPress/WooCommerce agencies, and fintech educators can request custom VIP commission overrides above the default 20% via /contact.",
    },
  ]);

  const other = buildAffiliateFaqs(OTHER);
  assert.match(other[0].question, /How is the 25% affiliate revenue share/);
  assert.match(other[0].answer, /flat 0\.75% protocol routing fee .* earn 25% of that protocol fee by default \(equal to 0\.1875% of gross/);
  assert.match(other[1].answer, /with a low \$50\.00 minimum threshold\./);
  assert.deepEqual(findSettingsTokens(JSON.stringify(other)), []);

  assert.equal(partnerRateOfVolume(W), "0.10%");
  assert.equal(partnerRateOfVolume({ ...W, affiliateSharePercent: 25 }), "0.125%");
  assert.equal(partnerRateOfVolume({ ...W, feePercent: 1, affiliateSharePercent: 30 }), "0.30%");
});

test("the earnings estimator uses the configured share, fee and minimum payout", () => {
  const dict = DICTIONARIES.en;
  // From the provider when the page passes nothing.
  const fromProvider = html(
    createElement(SettingsTextProvider, { values: OTHER }, createElement(AffiliateEarningsCalculator, { dict }))
  );
  assert.ok(fromProvider.includes("25% Recurring Share Estimator"), fromProvider.slice(0, 400));
  assert.ok(fromProvider.includes("(25% of<!-- --> <!-- -->0.75<!-- -->% Fee)") || fromProvider.includes("(25% of 0.75% Fee)"));
  assert.ok(fromProvider.includes("Paid in USDC or USDT once your balance reaches $50."));
  // The page's values win.
  const fromProps = html(
    createElement(
      SettingsTextProvider,
      { values: OTHER },
      createElement(AffiliateEarningsCalculator, { dict, defaultSharePct: 30, activeFeePercent: 0.5, minPayoutUsd: 12.5 })
    )
  );
  assert.ok(fromProps.includes("30% Recurring Share Estimator"));
  assert.ok(fromProps.includes("once your balance reaches $12.50."));
  // No provider: the WRITTEN values.
  const plain = html(createElement(AffiliateEarningsCalculator, { dict }));
  assert.ok(plain.includes("20% Recurring Share Estimator") && plain.includes("once your balance reaches $10."));
});

// ---------------------------------------------------------------------------
// Glossary, llms, structured data, metadata, ad slots

test("glossary: the definitions quote the configured fee and read as written at the WRITTEN values", () => {
  const written = applySettingsTextDeep(GLOSSARY_TERMS, W);
  const def = (terms: typeof GLOSSARY_TERMS, slug: string) => terms.find((t) => t.slug === slug)!.definition;
  assert.equal(
    def(written, "atomic-split-settlement"),
    "An EVM execution pattern where a single customer transaction simultaneously transfers the net sale amount (99.5% by default) directly to the merchant payout wallet and the protocol routing fee (0.5%) to the platform treasury. Either both transfers succeed in the same block or the entire transaction reverts cleanly."
  );
  assert.match(def(written, "protocol-routing-fee"), /^The flat 0\.50% software routing split executed atomically by PayvifyRouter\.sol during settlement \(permanently capped at MAX_FEE_BPS = 500 or 5\.00%/);
  const other = applySettingsTextDeep(GLOSSARY_TERMS, OTHER);
  assert.match(def(other, "atomic-split-settlement"), /net sale amount \(99\.25% by default\) .* routing fee \(0\.75%\)/);
  assert.match(def(other, "protocol-routing-fee"), /^The flat 0\.75% software routing split/);
  assert.deepEqual(findSettingsTokens(JSON.stringify(other)), []);
});

test("llms: the coin lines and the WooCommerce line follow the confirmations and the pairs switched on", () => {
  assert.equal(
    applySettingsText(ACCEPT_PAGE_LLMS_TEXT.ltc.summary, W),
    "Native Litecoin to the merchant's own address, priced at the live rate and counted after two blocks; the {fee} platform fee goes on the fee balance."
  );
  assert.equal(
    applySettingsText(ACCEPT_PAGE_LLMS_TEXT.doge.summary, W),
    "Native Dogecoin to the merchant's own address, priced at the live rate and counted after six one-minute blocks; the {fee} platform fee goes on the fee balance."
  );
  const lines = applySettingsText(buildAcceptLlmsLines("https://payvify.io", 0.75), OTHER);
  assert.match(lines, /counted after ten one-minute blocks; the 0\.75% platform fee/);
  assert.deepEqual(findSettingsTokens(lines), []);
  assert.ok(applySettingsText(wooCommerceSolutionSummary(), W).includes("any of the 22 network and coin pairs"));
  assert.ok(applySettingsText(wooCommerceSolutionSummary(), OTHER).includes("any of the 21 network and coin pairs"));
  assert.equal(litecoinWaitPhrase(W.confirmations.litecoin), "about five minutes");
  assert.equal(litecoinWaitPhrase(6), "about 15 minutes");
  assert.equal(litecoinWaitPhrase(1), "about three minutes");
});

test("llms files: every literal setting is a token or worked out from the values", () => {
  const short = read("src", "app", "llms.txt", "route.ts");
  // "a" or "an" comes with the value ({{affiliate_share,a}}: "an 18%").
  assert.match(short, /paying \{\{affiliate_share,a\}\} recurring share of settled protocol fees/);
  // The intro lists every pair the code supports, then the pairs paused now.
  assert.match(short, /: \$\{mainnetPairCount\(\)\} network and coin pairs in all\.\$\{pausedNote \? ` \$\{pausedNote\}` : ""\}/);
  assert.match(short, /const pausedNote = pausedPairsSentence\(pausedRailKeysFromValues\(settingsText\)\);/);
  assert.match(short, /counted after \{\{blocks:litecoin,word\}\} \(\$\{litecoinWaitPhrase\(settingsText\.confirmations\.litecoin\)\}\)/);
  // "one one-minute block" at a single confirmation: the noun agrees with the count.
  assert.match(short, /counted after \{\{confirmations:dogecoin,word\}\} one-minute \{\{blocks:dogecoin,unit\}\}/);
  assert.doesNotMatch(short, /\b20% recurring|two blocks|six one-minute/);
  const full = read("src", "app", "llms-full.txt", "route.ts");
  assert.match(full, /\{\{confirmations:litecoin,noun\}\}\) is verified/);
  assert.match(full, /Dogecoin \(\{\{confirmations:dogecoin,noun\}\}\)/);
  assert.match(full, /adds \{\{wl_surcharge,a\}\} surcharge until a store has settled \{\{wl_free_threshold\}\}, then it is free/);
  assert.doesNotMatch(full, /mainnetPairCount\(\)|0\.5% surcharge|\$20,000|\b[26] confirmations/);
  // The whole text still goes through the values (the existing render tests check the call).
  for (const source of [short, full]) assert.match(source, /applySettingsText\(`# Payvify/);
  assert.equal(applySettingsText("{{confirmations:litecoin,noun}}", W), "2 confirmations");
});

test("structured data: the coin and network counts and any token a page passes become the values", () => {
  const featureList = (settingsText?: ResolvedSettingsTextValues) => {
    const graph = buildSchemaGraph({ includeSoftwareApp: true, settingsText })["@graph"];
    return (graph.find((n) => n["@type"] === "SoftwareApplication")!.featureList as string[])[0];
  };
  assert.match(featureList(), /^11 coins on 9 networks: USDC/);
  assert.match(featureList(W), /^11 coins on 9 networks: USDC/);
  assert.match(featureList(OTHER), /^10 coins on 8 networks: USDC/);
  const withFaq = buildSchemaGraph({ faqs: [{ question: "Fee?", answer: "{{fee_percent}} per payment." }], settingsText: OTHER });
  assert.ok(JSON.stringify(withFaq).includes("0.75% per payment."));
  assert.deepEqual(findSettingsTokens(JSON.stringify(withFaq)), []);
  // Liquid and Handlebars variables are not ours and stay as they are.
  const liquid = buildSchemaGraph({ faqs: [{ question: "Liquid?", answer: "{{ order.total_price }} and {{#each}}" }] });
  assert.ok(JSON.stringify(liquid).includes("{{ order.total_price }} and {{#each}}"));
});

test("page metadata: tokens become the values before the title is shortened and the card is signed", () => {
  const meta = buildPageMetadata({
    title: "About Payvify — Non-Custodial Philosophy, {{fee_percent}} Revenue Model & Architecture",
    description: "A transparent {{fee_percent}} fee model on {{network_count}} networks.",
    path: "/about",
    keywords: ["{{fee_percent}} crypto gateway"],
    settingsText: OTHER,
  });
  const text = JSON.stringify(meta);
  assert.deepEqual(findSettingsTokens(text), []);
  assert.equal(meta.description, "A transparent 0.75% fee model on 8 networks.");
  assert.deepEqual(meta.keywords, ["0.75% crypto gateway"]);
  const image = (meta.openGraph as { images: Array<{ url: string }> }).images[0].url;
  assert.ok(new URLSearchParams(image.split("?")[1]).get("t")!.includes("0.75% Revenue Model"), image);
  // Without values: the built-in ones, never a raw token.
  const plain = buildPageMetadata({ title: "Fee {{fee_percent}}", description: "On {{network_count}} networks.", path: "/x" });
  assert.equal(plain.description, "On 9 networks.");
  assert.deepEqual(findSettingsTokens(JSON.stringify(plain)), []);
});

test("ad slots: tokens in a slot's HTML become the values, also in the sandboxed frame", () => {
  const slot = '<div>Accept {{coin_count}} Coins on {{network_count}} Networks at a {{fee_percent,dp2}} Flat Fee</div><script>void 0</script>';
  const out = html(
    createElement(SettingsTextProvider, { values: OTHER }, createElement(AdSlotClient, { slotKey: "header_banner", htmlCode: slot, trackImpression: false }))
  );
  assert.ok(out.includes("Accept 10 Coins on 8 Networks at a 0.75% Flat Fee"), out);
  assert.deepEqual(findSettingsTokens(out), []);
  const banner = read("src", "components", "AdSlotBanner.tsx");
  assert.match(banner, /const settingsText = await getSettingsTextValues\(\);/);
  assert.match(banner, /htmlCode=\{applySettingsText\(slot\.html_code, settingsText\)\}/);
  assert.match(banner, /aria-label=\{applySettingsText\(slot\.label, settingsText\)\}/);
});

// ---------------------------------------------------------------------------
// Wiring, checked on the source (these files read the database or need Next.js)

test("the root layout reads the values once, renders the dictionary with them and mounts the provider", () => {
  const layout = read("src", "app", "layout.tsx");
  assert.match(layout, /const settingsText = await getSettingsTextValues\(\);/);
  assert.match(layout, /const dict = renderSettingsDictionary\(locale, settingsText\);/);
  assert.match(layout, /<SettingsTextProvider values=\{settingsText\}>[\s\S]*<CookieConsentProvider[\s\S]*<Header[\s\S]*<main[\s\S]*<\/CookieConsentProvider>\s*<\/SettingsTextProvider>/);
  assert.match(layout, /<Footer dict=\{dict\} settingsText=\{settingsText\} \/>/);
  // The site-wide metadata is generated per request with the values.
  assert.match(layout, /export async function generateMetadata\(\): Promise<Metadata> \{\s*return applySettingsTextDeep\(ROOT_METADATA, await getSettingsTextValues\(\)\);/);
  assert.doesNotMatch(layout, /export const metadata\b/);
  assert.equal((layout.match(/\(\{\{fee_percent\}\} Flat Fee\)/g) ?? []).length, 2, "Open Graph and Twitter titles");
  assert.equal(
    applySettingsText("Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway ({{fee_percent}} Flat Fee)", W),
    "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway (0.5% Flat Fee)"
  );
});

test("every page reads its dictionary with the super admin values", () => {
  const pages = [
    ["admin", "blog", "page.tsx"],
    ["admin", "page.tsx"],
    ["affiliates", "page.tsx"],
    ["blog", "page.tsx"],
    ["contact", "page.tsx"],
    ["dashboard", "links", "page.tsx"],
    ["dashboard", "page.tsx"],
    ["glossary", "page.tsx"],
    ["guides", "page.tsx"],
    ["guides", "[slug]", "page.tsx"],
    ["layout.tsx"],
    ["login", "page.tsx"],
    ["page.tsx"],
    ["pay", "[invoice_id]", "page.tsx"],
    ["register", "page.tsx"],
    ["u", "[username]", "page.tsx"],
  ];
  for (const parts of pages) {
    const source = read("src", "app", ...parts);
    const name = parts.join("/");
    assert.doesNotMatch(source, /\bgetDictionary\(/, name);
    assert.match(source, /await getSettingsDictionary\(|renderSettingsDictionary\(locale, settingsText\)/, name);
  }
});

test("header, footer, preview image and pages render the fee and counts with the values", () => {
  const header = read("src", "components", "Header.tsx");
  assert.match(header, /const \{ tDeep \} = useSettingsText\(\);\s*const solutionsMenuLinks = tDeep\(SOLUTIONS_MENU_LINKS\);/);
  assert.match(header, /label: "Accept USDC \(\{\{fee_percent\}\}\)"/);
  assert.match(header, /desc: "Replace 4\.5% SWIFT wires with \{\{fee_percent\}\} USDC"/);
  assert.doesNotMatch(header, /SOLUTIONS_MENU_LINKS\.(map|slice)/);
  assert.doesNotMatch(header, /\b0\.5%/);
  const footer = read("src", "components", "Footer.tsx");
  assert.match(footer, /\{t\("Accept USDC \(\{\{fee_percent\}\}\)"\)\}/);
  assert.doesNotMatch(footer, /\b0\.5%/);

  const og = read("src", "app", "opengraph-image.tsx");
  assert.match(og, /export const dynamic = "force-dynamic";/);
  assert.match(og, /applySettingsText\("EVM Layer-2s · Solana \(~0\.4s\) · Bitcoin UTXO · \{\{fee_percent\}\} Flat Fee", settingsText\)/);
  const cache = /"public, max-age=(\d+), s-maxage=(\d+), stale-while-revalidate=\d+"/.exec(og);
  assert.ok(cache && Number(cache[1]) <= 600 && Number(cache[2]) <= 600, "the card is kept for ten minutes at most");
  const card = read("src", "app", "og", "route.tsx");
  assert.match(card, /hasSettingsTokens\(signedTitle\) \|\| hasSettingsTokens\(signedKicker\) \? await getSettingsTextValues\(\) : null/);

  for (const [file, patterns] of [
    [["src", "app", "page.tsx"], [/const settingsText = await getSettingsTextValues\(\);\n\s+return buildPageMetadata\(\{/, /description: homeMetaDescription\(settingsText\)/, /<PaymentJourney settingsText=\{settingsText\} \/>/, /baseConfirmations=\{settingsText\.confirmations\.base\}/, /settingsText=\{settingsText\}/]],
    [["src", "app", "about", "page.tsx"], [/settingsText: await getSettingsTextValues\(\)/, /settingsText=\{settingsText\}/, /transparent \{\{fee_percent\}\} revenue model/]],
    [["src", "app", "affiliates", "page.tsx"], [/settingsText: await getSettingsTextValues\(\)/, /const faqs = buildAffiliateFaqs\(settingsText\);/, /Once your balance reaches \{\{affiliate_min_payout,dp2\}\}, payouts settle/, /minPayoutUsd=\{settingsText\.affiliateMinPayoutUsd\}/]],
    [["src", "app", "glossary", "page.tsx"], [/const terms = applySettingsTextDeep\(GLOSSARY_TERMS, settingsText\);/, /<GlossaryClient terms=\{terms\}/, /interactive \{\{fee_percent\}\} comparator/]],
    [["src", "app", "no-kyc-compliance", "page.tsx"], [/export const dynamic = "force-dynamic";/, /applySettingsTextDeep\(COMPARISON_ROWS, settingsText\)/, /\{\{fee_percent,dp2\}\} flat atomic routing/, /applySettingsText\("\{\{net_percent\}\}", settingsText\)/, /exact \{\{fee_percent\}\} protocol routing fees/]],
  ] as Array<[string[], RegExp[]]>) {
    const source = read(...file);
    for (const rx of patterns) assert.match(source, rx, `${file.join("/")}: ${rx}`);
  }
});
