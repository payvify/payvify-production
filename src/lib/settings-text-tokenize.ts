/**
 * Turns literal statements of the WRITTEN settings in English text into
 * settings tokens (settings-text.ts), so the text follows the super admin.
 * Server and script use only (codemod, stored content); kept out of
 * settings-text.ts so client bundles do not carry it.
 *
 *   tokenizeSettingsLiterals("Payvify charges a 0.5% flat fee.")
 *     -> { text: "Payvify charges a {{fee_percent}} flat fee.", converted: [...], review: [] }
 *
 * Only literal statements of the WRITTEN values in an English setting
 * context are converted, and only when rendering the result at the WRITTEN
 * values gives back the input exactly. Anything ambiguous is left as it is
 * and listed under `review` with a reason. A converted text comes back
 * unchanged (idempotent): existing tokens are never touched.
 *
 * What it converts (each only in the right context, see classify*):
 *   0.5% / 0.50%       fee_percent (Payvify's fee) or wl_surcharge (white-label)
 *   99.5% / 99.50%     net_percent (what the merchant keeps)
 *   50 bps, 9950 bps   fee_bps, net_bps
 *   1%                 wl_total_percent (fee plus surcharge, white-label only)
 *   20%                affiliate_share
 *   $ amounts          fee_of / net_of / wl_fee_of / affiliate_of when the
 *                      same sentence holds the amount they derive from;
 *                      $20,000 wl_free_threshold, $0.50 min_invoice,
 *                      $1,000,000 max_invoice, $10 affiliate_min_payout
 *   coin amounts       fee_units / net_units (same coin, same sentence)
 *   30 minutes         invoice_expiry (the invoice or payment window)
 *   9 networks, 11 coins, 22 pairs   network_count, coin_count, rail_count
 *   N blocks / N confirmations       blocks:<net> / confirmations:<net>,noun
 *                      when the sentence names exactly that one network
 *
 * Never: fenced code, inline code that looks like code, URLs and paths,
 * HTML tags, existing tokens, Liquid/Handlebars ("{{ var }}"), another
 * company's rates (Stripe, PayPal, Coinbase Commerce, BitPay, NOWPayments,
 * CoinGate, Binance Pay, card networks, banks, processors), slippage, FX,
 * spreads, interchange, failure, chargeback or conversion rates, APY, taxes.
 * The fee-balance limit ($5) is never converted here: it is listed for review.
 *
 * Consistency: figures tied by arithmetic convert together or not at all,
 * and a rate is left for review when an amount next to it may be computed
 * from it (a fee, a net, a saving, cents) and cannot follow it. The same
 * holds across a paragraph, a list or a table (a worked example), and a
 * paragraph ending with ":" belongs with the block it introduces.
 */

import {
  SETTINGS_TEXT_NETWORKS,
  WRITTEN_SETTINGS_TEXT_VALUES as W,
  applySettingsText,
  buildSettingsToken,
  renderSettingsToken,
  type SettingsTextNetwork,
  type SettingsTokenFlag,
} from "./settings-text";

export interface SettingsTokenConversion {
  /** The token written in place of the literal. */
  token: string;
  /** The literal it replaced (what the token renders at the WRITTEN values). */
  literal: string;
  /** The text around it, on one line. */
  context: string;
  /** Where the literal starts in the input. */
  index: number;
}

export interface SettingsTokenReview {
  literal: string;
  context: string;
  /** Why it was not converted. */
  reason: string;
  index: number;
}

export interface SettingsTokenizeResult {
  text: string;
  converted: SettingsTokenConversion[];
  review: SettingsTokenReview[];
}

export interface SettingsTokenizeOptions {
  /**
   * Context the text itself does not hold, such as the property name the
   * string sits under ("payvifyFee") or the entity named next to it in the
   * same object ("NOWPayments"). Used for classification, never converted.
   */
  hint?: string;
}

// ---------------------------------------------------------------------------
// Word lists (matched against lower-case text)

const COMPETITOR =
  /\b(?:stripe|paypal|coinbase|bitpay|nowpayments|now payments|coingate|binance|adyen|wise|revolut|payoneer|skrill|2checkout|braintree|klarna|apple pay|google pay|venmo|cash app|alipay|wechat pay|razorpay|mollie|checkout\.com|worldpay|authorize\.net|visa|mastercard|amex|american express|gumroad|patreon|substack|etsy|amazon|app store|play store|steam|twitch|youtube|onlyfans|fiverr|upwork|kickstarter|eventbrite|ticketmaster|airbnb|booking\.com|expedia|buymeacoffee|buy me a coffee|ko-fi|teachable|kajabi|thinkific|udemy|lemon ?squeezy|paddle|fastspring|chargebee|recurly|btcpay|opennode|moonpay|transak|western union|remitly|moneygram|sumup|zettle|square|shopify payments|banks?|banking|processors?|psps?|acquir(?:er|ers|ing)|cards?|card networks?|wires?|swift|ach|sepa|(?<!non[- ])custodial|exchanges|crypto exchange|cex|dex|uniswap|competitors?|merchant accounts?|legacy gateways?)\b/;

/** Rates that are not Payvify's fee, whatever number they carry. */
const CONCEPT =
  /\b(?:slippage|spreads?|fx|forex|foreign exchange|exchange rates?|interchange|failures?|failed|declines?|declined|chargebacks?|disputes?|conversions?|converting|apy|apr|yields?|interest|inflation|tax|taxes|vat|gst|withholding|discounts?|rebates?|cashback|cash back|tips?|royalt(?:y|ies)|price impact|tolerance|deviation|variance|volatility|depeg|premiums?|markups?|margins?|drops?|increases?|decreases?|growth|grew|uptime|availability|sla|success|accuracy|error rate|abandonment|churn|retention|refunds?|reserves?|holdbacks?|gas|network fees?|miner fees?|bridges?|staking|cuts?|devaluation)\b/g;

const NEGATION = /\b(?:zero|no|without|non|never|not|free of|0%)\b/;

const FEE_WORDS =
  /\b(?:fees?|payvify(?:'s|’s)?|payvifyrouter(?:\.sol)?|platform|router|routing|flat|rates?|charges?|charged|charging|commission|costs?|deducted|deducts?|settlement|protocol|split|splits|pricing|priced|pays?|paying|paid|per (?:transaction|payment|invoice|sale|order)|take rate|atomic|treasury)\b/;

/** A fee word bound to the literal right before or after it. */
const FEE_BIND_BEFORE = /(?:\bpayvify(?:'s|’s)?|\bpayvifyrouter(?:\.sol)?|\bour|\bits|\bthe router|\bthe platform|\bthe protocol)\s*$/;
const FEE_BIND_AFTER = /^\s*(?:\*\*|`|\))?\s*(?:flat|fee|fees|routing|router|protocol|platform|atomic|split|commission|non-custodial)\b/;

const NET_WORDS =
  /\b(?:keeps?|kept|keeping|receives?|received|receiving|net|settles?|settled|settling|lands?|arrives?|goes|routes?|routed|routing|transfers?|transferred|payouts?|merchants?|wallets?|retain(?:s|ed)?|credited|gets?|split|atomic|direct(?:ly)?|you|your|payvify(?:'s|’s)?|payvifyrouter(?:\.sol)?|fees?)\b/;
const NET_EXCLUDE =
  /\b(?:uptime|availability|sla|success|accuracy|reliab\w*|confidence|probability|percentile|delivery rate|guarantee\w*|attacks?|detection|coverage|of (?:users|customers|buyers|visitors))\b/;

/** White-label wording. A "surcharge" counts unless it is an FX, card, bank or network one, or "zero/no surcharges". */
const WL =
  /\bwhite[- ]?label(?:ed|ing)?\b|\bwhitelabel\b|\bbrand-owned\b|(?<!\b(?:fx|forex|cross-border|card|international|currency|conversion|foreign|bank|wire|network|zero|no|hidden)[\s-]+)\bsurcharges?\b/;
/** Words right before a percentage that make it an extra on top of the fee. */
const EXTRA_BEFORE = /(?:\b(?:extra|another|additional|adds?|added|plus)|\+)\s*$/;
const EXTRA_AFTER = /^\s*(?:\*\*|`)?\s*(?:extra|surcharges?|on top\b|more\b)/;
/** Words right before a percentage that make it the standard platform fee. */
const STANDARD_BEFORE = /(?:\b(?:standard|platform|base|usual|normal|its|payvify(?:'s|’s)?)|\bthe (?:platform|protocol|routing) fee of)\s*$/;

const AFFILIATE =
  /\baffiliat\w*|\breferr\w*|\brefer\b|\bpartners? program\w*|\bpartnerprogramm\b|\brevenue share\b|\brecurring (?:revenue |protocol (?:fee )?)?share\b|\bshare of (?:the |payvify(?:'s|’s) |our )?(?:protocol |platform |routing |router )*(?:fees?|revenue)\b|\bof (?:payvify(?:'s|’s) |the )?(?:protocol|platform|routing)(?: routing)? fees?\b/;
const AFFILIATE_EXCLUDE =
  /\b(?:vat|tax\w*|discount\w*|off|save|saves|saving|savings|faster|slower|increase\w*|decrease\w*|growth|conversion\w*|apple|app store|play store|steam|cut|cuts)\b/;

const PAYOUT = /\bpayouts?\b|\bpaid out\b|\bwithdraw\w*|\bthreshold\b|\bminimum\b|\bstarting at\b|\bonce\b|\breach(?:es|ed)?\b|\bpaid (?:directly|straight|to)\b/;

const INVOICE_WINDOW =
  /\binvoices?\b|\bwindow\b|\bexpir\w*|\bvalid\w*|\bcountdown\b|\btimer\b|\bstays? open\b|\bopen for\b|\bprice lock\w*|\blocks? (?:the )?(?:price|rate|amount|quote)\b|\bquotes?\b|\bto pay\b|\bpay within\b|\bpayment page\b|\bcheckout\b|\breservations?\b/;
const DURATION_EXCLUDE =
  /\bset ?up\b|\bsetup\b|\bintegrat\w*|\binstall\w*|\bonboard\w*|\bread(?:ing)?\b|\bcall\b|\bmeetings?\b|\bdemo\b|\bsupport\b|\brespon\w*|\bwebhooks?\b|\bretr(?:y|ies)\b|\bconfirm\w*|\bblocks?\b|\bmempool\b|\bcron\b|\bsweep\w*|\bjobs?\b|\blogin\b|\bsign[- ]?in\b|\bpasswords?\b|\blockout\b|\bcooldown\b|\brate limit\w*|\btokens?\b|\bjwt\b|\bcookies?\b|\bsessions?\b|\bspinners?\b|\bdeploy\w*|\bbuilds?\b|\bcourses?\b|\blessons?\b|\bclass(?:es)?\b|\bconsult\w*|\bappointments?\b|\bwebinars?\b|\bvideos?\b|\bpodcasts?\b|\btakes?\b|\btook\b|\bless than\b|\bin under\b|\bspend\w*\b|\bsecrets?\b|\brotat\w*|\bkeys?\b|\boverlap\w*/;

const MIN_WORDS = /\bminimum\b|\bmin\b|\bat least\b|\bsmallest\b|\blowest\b|\bas low as\b|\bdown to\b|\bstarting (?:at|from)\b|\bfloor\b|\bfrom\b/;
const MAX_WORDS = /\bmaximum\b|\bmax\b|\bup to\b|\bas large as\b|\blargest\b|\bcap(?:ped)?\b|\bceiling\b|\bat most\b/;
const AMOUNT_WORDS =
  /\binvoices?\b|\bpayments?\b|\bamounts?\b|\borders?\b|\bcharges?\b|\btransactions?\b|\bcheckouts?\b|\bpayment links?\b|\bprices?\b/;
const SMALL_AMOUNT_EXCLUDE = /\bgas\b|\bof (?:native )?(?:eth|pol|bnb|sol|trx)\b|\bnetwork fees?\b|\bbridges?\b|\bspreads?\b|\bsolvers?\b/;

const LIMIT_WORDS = /\bfee balance\b|\blimit\b|\bpaus\w*|\bowed?\b|\breach(?:es|ed)?\b|\bsuch payments\b|\bof sales\b|\buntil you pay\b/;

const FEE_NEAR =
  /\b(?:fees?|payvify(?:'s|’s)?|platform|protocol|routing|router|deducted|deducts?|costs?|charges?|charged|commission|split|cut|takes?|pays?|paying|paid|adds?|added|owed?|expense|surcharges?)\b/;
const NET_NEAR =
  /\b(?:keeps?|kept|receives?|received|net|settles?|settled|lands?|arrives?|goes to|to you|to your|wallets?|merchants?|payouts?|retained?|credited|gets?|debited)\b/;

const BASE_AFTER =
  /^\s*(?:usd\s+|usdc\s+|usdt\s+)?(?:order|sale|payment|invoice|purchase|transaction|ticket|subscription|plan|contract|retainer|deal|cart|checkout|bill|booking|top-up|item|product|course|membership|donation|gross|worth|milestone|charge|of (?:sales|volume|revenue|payments)|in (?:sales|volume|revenue))/;
const BASE_BEFORE = /\b(?:on|for|of|from|with|over)\s+(?:a|an|the|every|each|your)?\s*$/;

const BLOCK_POSITIVE =
  /\bconfirm\w*|\bfinal\w*|\bwaits?\b|\bwaiting\b|\brequire[sd]?\b|\bcounts?\b|\bafter\b|\bsettles?\b|\bcredited\b|\buntil\b|\bsecure[sd]?\b|\bpayments?\b|\bdeep\b|\bconfigurable\b|\bdefault\b/;
const BLOCK_EXCLUDE =
  /\bbehind\b|\bahead\b|\blag\w*|\breorg\w*|\bexchanges?\b|\bindustry\b|\btypically\b|\busually\b|\bmost\b|\bmany\b|\bcoinbase\b|\bkraken\b|\bbinance\b|\bstandard\b|\btraditional\w*|\bper\b|\bevery\b/;
/** A time stated next to a block count ("6 blocks, about six minutes", "~10 min (1 block)"). */
const DURATION_WORDS =
  /(?:\d+(?:\.\d+)?|\ba|\ban|\bone|\btwo|\bthree|\bfour|\bfive|\bsix|\bseven|\beight|\bnine|\bten|\bfifteen|\btwenty|\bthirty|\bsixty|\bhalf an?)[\s-]*(?:sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?)\b/i;

/** How each network can be named in a sentence (case-sensitive). */
const NETWORK_NAMES: Record<SettingsTextNetwork, RegExp> = {
  base: /\bBase\b(?![\s-]*(?:[Ff]ee|[Rr]ate|[Pp]rice|[Aa]mount|[Cc]urrency|[Uu]nits?|[Pp]rocessing|[Pp]ricing|[Pp]lan|[Ll]ayer|[Cc]ase|URL|64|58|[Ss]alary|[Pp]ay|[Cc]ost|[Mm]odel|[Tt]ier)\b)|\bBase Mainnet\b/,
  polygon: /\bPolygon\b|\bPOL\b/,
  arbitrum: /\bArbitrum\b/,
  bsc: /\bBNB Smart Chain\b|\bBNB Chain\b|\bBSC\b|\bBNB\b/,
  solana: /\bSolana\b|\bSOL\b/,
  bitcoin: /\bBitcoin\b|\bBTC\b/,
  litecoin: /\bLitecoin\b|\bLTC\b/,
  dogecoin: /\bDogecoin\b|\bDOGE\b/,
  tron: /\bTRON\b|\bTron\b|\bTRX\b|\bTRC-?20\b/,
};

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

// ---------------------------------------------------------------------------
// Text structure

interface Span {
  start: number;
  end: number;
}

interface Sentence extends Span {
  /** Separate parts of the sentence (comparison sides, table cells). */
  segments: Array<Span & { hint: string }>;
}

type CandClass =
  | "fee_pct"
  | "net_pct"
  | "aff_pct"
  | "one_pct"
  | "derived_pct"
  | "fee_bps"
  | "net_bps"
  | "money"
  | "units"
  | "duration"
  | "half_hour"
  | "count"
  | "count_hint"
  | "other_duration"
  | "blocks";

interface Cand {
  cls: CandClass;
  /** The whole literal (for messages). */
  start: number;
  end: number;
  /** The part a token replaces (the number of "9 networks", "0.5" of "0.5 percent"). */
  repStart: number;
  repEnd: number;
  value: number;
  /** Decimals as written. */
  decimals: number;
  negative?: boolean;
  spaced?: boolean;
  bare?: boolean;
  shortSuffix?: string;
  unit?: string;
  countKind?: "network" | "coin" | "rail";
  numberText?: string;
  noun?: "block" | "confirmation";
  adjectival?: boolean;
  nounCase?: "lower" | "title" | "upper";
  /** "30 min" rather than "30 minutes". */
  abbreviated?: boolean;
  /** The masked text right before and after the literal (for the derived-duration check). */
  afterText?: string;
  beforeText?: string;
  /** An amount written in cents ("2.5 cents", "half a cent"): never converted. */
  cents?: boolean;
  sentence: Sentence;
  segment: Span & { hint: string };
  /** Decision. */
  token?: string;
  review?: string;
  /** The literals an arithmetic result is tied to (its base, the rates). */
  linkedTo?: Cand[];
  /** A setting value by itself ($20,000 threshold, $0.50 minimum, ...). */
  isSetting?: boolean;
  /** The amount another amount in the sentence derives from. */
  isBase?: boolean;
}

function lower(s: string): string {
  return s.toLowerCase();
}

/** Same-length copy of the text with protected parts blanked out. */
function maskProtected(text: string): string {
  const chars = text.split("");
  const blank = (start: number, end: number) => {
    for (let i = start; i < end && i < chars.length; i++) if (chars[i] !== "\n") chars[i] = " ";
  };
  const each = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      fn(m);
      if (m[0].length === 0) re.lastIndex++;
    }
  };
  // Fenced code blocks (``` or ~~~), to the closing fence or the end.
  each(/(^|\n)[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[^\n]*|$)/g, (m) => blank(m.index, m.index + m[0].length));
  // Existing tokens, Liquid/Handlebars, template tags.
  each(/\{\{[^{}\n]*\}\}|\{%[^%\n]*%\}/g, (m) => blank(m.index, m.index + m[0].length));
  // Inline code that looks like code (an assignment, a call, braces, quotes).
  each(/`[^`\n]+`/g, (m) => {
    const inner = m[0].slice(1, -1);
    if (/[=;{}<>"'[\]\\]|=>|\w\(|\(\)|^\s*[a-z_]+[.:]\w/.test(inner)) blank(m.index, m.index + m[0].length);
  });
  // URLs, Markdown link targets, site paths, HTML tags.
  each(/\bhttps?:\/\/[^\s<>"'`)\]]+/g, (m) => blank(m.index, m.index + m[0].length));
  each(/\]\(([^)\s]*)\)/g, (m) => blank(m.index + 2, m.index + m[0].length - 1));
  each(/(^|[\s(["'`])(\/[A-Za-z0-9@][\w\-./@:%?=&#]*)/g, (m) =>
    blank(m.index + m[1].length, m.index + m[0].length)
  );
  each(/<\/?[A-Za-z][^<>\n]*>/g, (m) => blank(m.index, m.index + m[0].length));
  return chars.join("");
}

const ABBREVIATIONS = /(?:\bvs|\be\.g|\bi\.e|\betc|\bapprox|\binc|\bltd|\bno|\bu\.s|\bdr|\bmr|\bms|\bst|\bfig|\bcf)\.$/i;

const SEGMENT_SPLIT =
  /;|\s(?:vs\.?|versus|compared (?:to|with)|against|instead of|rather than|while|whereas|unlike|but)\s|\s[—–]\s|,\s(?:while|whereas|but)\s/gi;

function splitSegments(masked: string, start: number, end: number, hint = ""): Array<Span & { hint: string }> {
  const out: Array<Span & { hint: string }> = [];
  const part = masked.slice(start, end);
  let last = 0;
  SEGMENT_SPLIT.lastIndex = 0;
  for (let m = SEGMENT_SPLIT.exec(part); m; m = SEGMENT_SPLIT.exec(part)) {
    out.push({ start: start + last, end: start + m.index, hint });
    last = m.index + m[0].length;
  }
  out.push({ start: start + last, end, hint });
  return out;
}

function splitCells(line: string): Array<{ start: number; end: number }> {
  const cells: Array<{ start: number; end: number }> = [];
  let cellStart = line.indexOf("|") + 1;
  for (let i = cellStart; i < line.length; i++) {
    if (line[i] === "|" && line[i - 1] !== "\\") {
      cells.push({ start: cellStart, end: i });
      cellStart = i + 1;
    }
  }
  if (cellStart < line.length && line.slice(cellStart).trim()) cells.push({ start: cellStart, end: line.length });
  return cells;
}

/** Sentences of the text: lines, then sentence ends; table rows are sentences of cells. */
function splitSentences(masked: string): Sentence[] {
  const out: Sentence[] = [];
  let tableHeader: string[] | null = null;
  let lineStart = 0;
  const lines = masked.split("\n");
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const trimmed = line.trim();
    const isRow = trimmed.startsWith("|") && trimmed.indexOf("|", 1) > 0;
    if (isRow) {
      const cells = splitCells(line);
      const isSeparator = cells.length > 0 && cells.every((c) => /^\s*:?-{2,}:?\s*$/.test(line.slice(c.start, c.end)));
      const next = lines[li + 1]?.trim() ?? "";
      if (!isSeparator && /^\|?\s*:?-{2,}/.test(next)) {
        tableHeader = cells.map((c) => line.slice(c.start, c.end));
      }
      if (!isSeparator) {
        const segments = cells.map((c, i) => ({
          start: lineStart + c.start,
          end: lineStart + c.end,
          hint: tableHeader && tableHeader !== null && !/^\|?\s*:?-{2,}/.test(next) ? (tableHeader[i] ?? "") : "",
        }));
        out.push({ start: lineStart, end: lineStart + line.length, segments });
      }
    } else {
      tableHeader = null;
      // Sentence ends: . ! ? followed by space and a capital, digit, quote or Markdown mark.
      let sStart = 0;
      const re = /[.!?](?=\s+[A-Z0-9"“'(\[*_#`$])/g;
      for (let m = re.exec(line); m; m = re.exec(line)) {
        const upto = line.slice(0, m.index + 1);
        if (ABBREVIATIONS.test(upto) || /\d\.$/.test(upto) && /^\s*\d/.test(line.slice(m.index + 1))) continue;
        const end = m.index + 1;
        out.push({ start: lineStart + sStart, end: lineStart + end, segments: splitSegments(masked, lineStart + sStart, lineStart + end) });
        sStart = end;
      }
      out.push({
        start: lineStart + sStart,
        end: lineStart + line.length,
        segments: splitSegments(masked, lineStart + sStart, lineStart + line.length),
      });
    }
    lineStart += line.length + 1;
  }
  return out;
}

function sentenceAt(sentences: Sentence[], index: number): Sentence {
  for (const s of sentences) if (index >= s.start && index < s.end) return s;
  return sentences[sentences.length - 1];
}

function segmentAt(s: Sentence, index: number): Span & { hint: string } {
  for (const g of s.segments) if (index >= g.start && index < g.end) return g;
  return s.segments[s.segments.length - 1] ?? { start: s.start, end: s.end, hint: "" };
}

// ---------------------------------------------------------------------------
// Finding literals

function decimalsOf(s: string | undefined): number {
  return s ? s.length - 1 : 0;
}

function findCandidates(masked: string, sentences: Sentence[]): Cand[] {
  const out: Cand[] = [];
  const make = (
    c: Omit<Cand, "sentence" | "segment" | "repStart" | "repEnd"> & { repStart?: number; repEnd?: number }
  ): void => {
    const sentence = sentenceAt(sentences, c.start);
    out.push({
      ...c,
      repStart: c.repStart ?? c.start,
      repEnd: c.repEnd ?? c.end,
      sentence,
      segment: segmentAt(sentence, c.start),
    });
  };
  const scan = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    re.lastIndex = 0;
    for (let m = re.exec(masked); m; m = re.exec(masked)) fn(m);
  };

  // Percentages: 0.5%, 0.50%, 0.5 %, 0.5 percent, 99.5%, 20%, 1%; a minus
  // sign ("-0.5%") is kept so the sentence is not half converted; 0.1% is
  // the affiliate share of the fee (20% of 0.5%), a derived figure.
  scan(/(?<![\w.,$€£¥±/^])([-−])?(\d+)(\.\d+)?(\s?)(%|percent\b)/g, (m) => {
    const sign = m[1];
    if (sign && /[\w.]/.test(masked[m.index - 1] ?? "")) return; // "1-0.5%"
    const value = Number(m[2] + (m[3] ?? ""));
    const after = masked.slice(m.index + m[0].length, m.index + m[0].length + 4);
    if (/^\s?[–-]\s?\d/.test(after) || /^\d/.test(after)) return; // a range ("0.5%–1%")
    if (/[–-]\s?$/.test(masked.slice(Math.max(0, m.index - 2), m.index)) && !sign) return; // "1%–0.5%"
    const cls: CandClass | null =
      value === 0.5
        ? "fee_pct"
        : value === 99.5
          ? "net_pct"
          : value === 20 && !m[3]
            ? "aff_pct"
            : value === 1 && !m[3]
              ? "one_pct"
              : value === 0.1
                ? "derived_pct"
                : null;
    if (!cls) return;
    const isWord = m[5] === "percent";
    const numStart = m.index + (sign?.length ?? 0);
    const numEnd = numStart + m[2].length + (m[3]?.length ?? 0);
    make({
      cls,
      start: m.index,
      end: m.index + m[0].length,
      repStart: numStart,
      repEnd: isWord ? numEnd : m.index + m[0].length,
      value,
      decimals: decimalsOf(m[3]),
      negative: Boolean(sign),
      spaced: m[4] === " " && !isWord,
      bare: isWord,
    });
  });

  // Amounts in cents ("2.5 cents", "half a cent"): never converted, but they
  // keep a sentence from being half converted when they derive from the fee.
  scan(/(?<![\w.,$])(\d+(?:\.\d+)?)\s?(?:cents?\b|¢)|\bhalf a cent\b/gi, (m) => {
    make({
      cls: "money",
      start: m.index,
      end: m.index + m[0].length,
      value: m[1] ? Number(m[1]) / 100 : 0.005,
      decimals: 3,
      cents: true,
    });
  });

  // Basis points: 50 bps, 9950 bps.
  scan(/(?<![\w.,$])(50|9950)(\s?)(bps|basis points|bp)\b/g, (m) => {
    make({
      cls: m[1] === "50" ? "fee_bps" : "net_bps",
      start: m.index,
      end: m.index + m[0].length,
      repStart: m.index,
      repEnd: m.index + m[1].length,
      value: Number(m[1]),
      decimals: 0,
    });
  });

  // Dollar amounts.
  scan(/(?<![\w$€£.,])([-−])?\$(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:(k|K|M)\b)?(?![\d,]\d|\.\d)/g, (m) => {
    const base = Number(m[2].replace(/,/g, "") + (m[3] ?? ""));
    const mult = m[4] === "M" ? 1_000_000 : m[4] ? 1000 : 1;
    // "-$300" is negative; "sub-$10" is a hyphenated word, not a sign.
    const sign = Boolean(m[1]) && !/[A-Za-z0-9]/.test(masked[m.index - 1] ?? "");
    const start = m[1] && !sign ? m.index + 1 : m.index;
    make({
      cls: "money",
      start,
      end: m.index + m[0].length,
      value: base * mult,
      decimals: decimalsOf(m[3]),
      negative: sign,
      shortSuffix: m[4],
    });
  });

  // Coin amounts: 995 USDC, 0.5 USDT (not "Layer-2 USDC").
  scan(/(?<![\w$.,\-])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s(USDC|USDT|EURC|SOL|BTC|ETH|POL|BNB|LTC|DOGE|TRX)\b/g, (m) => {
    const numEnd = m.index + m[1].length + (m[2]?.length ?? 0);
    make({
      cls: "units",
      start: m.index,
      end: m.index + m[0].length,
      repStart: m.index,
      repEnd: numEnd,
      value: Number(m[1].replace(/,/g, "") + (m[2] ?? "")),
      decimals: decimalsOf(m[2]),
      unit: m[3],
    });
  });

  // 30 minutes, 30-minute, 30 Minutes, 30 min, thirty minutes.
  scan(/(?<![\w.,\-])(30|thirty|Thirty)([ \u00a0]|-)(minutes?|Minutes?|MINUTES?|mins?\b|Mins?\b)/g, (m) => {
    make({
      cls: "duration",
      start: m.index,
      end: m.index + m[0].length,
      value: 30,
      decimals: 0,
      numberText: m[1],
      adjectival: m[2] === "-",
      nounCase: /^[A-Z]{2}/.test(m[3]) ? "upper" : /^[A-Z]/.test(m[3]) ? "title" : "lower",
      abbreviated: !/^minute/i.test(m[3]),
    });
  });
  scan(/\bhalf[- ]an[- ]hour\b|\bhalf-hour\b/gi, (m) => {
    make({ cls: "half_hour", start: m.index, end: m.index + m[0].length, value: 30, decimals: 0 });
  });

  // Counts: 9 networks, 11 coins, 22 pairs (adjectives allowed in between).
  const countRe = (num: string, adjectives: string, nouns: string) =>
    new RegExp(
      `(?<![\\w.,$#\\-])(${num})((?:[\\s-]+(?:of\\s+(?:its|our|the|payvify's|payvify’s|these|those)\\s+)?(?:(?:${adjectives})[\\s-]+){0,4}))(${nouns})\\b`,
      "gi"
    );
  const countScan = (re: RegExp, kind: "network" | "coin" | "rail", value: number) =>
    scan(re, (m) => {
      if (!m[2] || !/\s|-/.test(m[2])) return;
      make({
        cls: "count",
        start: m.index,
        end: m.index + m[0].length,
        repStart: m.index,
        repEnd: m.index + m[1].length,
        value,
        decimals: 0,
        countKind: kind,
        numberText: m[1],
      });
    });
  countScan(
    countRe(
      "9|nine",
      "supported|mainnet|major|public|blockchain|different|live|production|payment|leading|popular|main|evm and non-evm",
      "networks?|blockchains?|chains?"
    ),
    "network",
    9
  );
  countScan(
    countRe(
      "11|eleven",
      "supported|major|popular|different|crypto|digital|payment|accepted|stable",
      "coins?|assets?|cryptocurrencies|cryptoassets|currencies|tokens|cryptos"
    ),
    "coin",
    11
  );
  countScan(
    countRe(
      "22",
      "network|coin|network-coin|network/coin|coin/network|coin-network|network-and-coin|and|payment|mainnet|supported|customer|customer-facing|chain|asset|unique",
      "pairs?|combinations?|rails|pairings|routes"
    ),
    "rail",
    22
  );

  // Other durations ("32 minutes", "1,800 seconds"): never converted; a
  // converted invoice window next to one is left for review.
  scan(/(?<![\w.,$])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[ \u00a0]|-)(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/gi, (m) => {
    make({ cls: "other_duration", start: m.index, end: m.index + m[0].length, value: 0, decimals: 0 });
  });

  // Counts with a noun no token pairs with ("eleven ways to pay"): review only.
  scan(
    /(?<![\w.,$#\-])(9|nine|11|eleven|22|twenty-two)[\s-]+(?:[a-z-]+\s+){0,2}?(ways to pay|ways|options|methods|payment methods|payment options|choices)\b/gi,
    (m) => {
      make({ cls: "count_hint", start: m.index, end: m.index + m[0].length, value: 0, decimals: 0, numberText: m[1] });
    }
  );

  // Blocks and confirmations: 6 blocks, 6-block, six blocks, 2 confirmations.
  scan(
    /(?<![\w.,$#\-])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)([ \u00a0]|-)(blocks?|confirmations?)\b/gi,
    (m) => {
      const n = /^\d/.test(m[1]) ? Number(m[1]) : WORD_NUMBERS[m[1].toLowerCase()];
      if (n === undefined) return;
      make({
        cls: "blocks",
        start: m.index,
        end: m.index + m[0].length,
        value: n,
        decimals: 0,
        numberText: m[1],
        adjectival: m[2] === "-",
        noun: m[3].toLowerCase().startsWith("block") ? "block" : "confirmation",
        nounCase: /^[A-Z]{2}/.test(m[3]) ? "upper" : /^[A-Z]/.test(m[3]) ? "title" : "lower",
        afterText: masked.slice(m.index + m[0].length, m.index + m[0].length + 40),
        beforeText: masked.slice(Math.max(0, m.index - 30), m.index),
      });
    }
  );

  // Overlaps: a review-only count gives way to anything else; otherwise keep
  // the longer literal (e.g. "$20k" over a shorter match).
  const overlaps = (a: Cand, b: Cand) => a !== b && a.start < b.end && b.start < a.end;
  const auxiliary = (c: Cand) => c.cls === "count_hint" || c.cls === "other_duration";
  const real = out.filter((c) => !auxiliary(c) || !out.some((o) => !auxiliary(o) && overlaps(c, o)));
  real.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Cand[] = [];
  for (const c of real) {
    const prev = kept[kept.length - 1];
    if (prev && c.start < prev.end) continue;
    kept.push(c);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Context helpers

interface Ctx {
  /** The sentence, lower case. */
  sentence: string;
  /** The segment holding the literal, lower case, with the table header cell. */
  segment: string;
  /** Up to `n` words before and after the literal, lower case. */
  before: string[];
  after: string[];
  hint: string;
}

function contextFor(masked: string, c: Cand, hint: string): Ctx {
  const s = c.sentence;
  const before = (masked.slice(s.start, c.start).match(/\S+/g) ?? []).map(lower);
  const after = (masked.slice(c.end, s.end).match(/\S+/g) ?? []).map(lower);
  return {
    sentence: lower(masked.slice(s.start, s.end)),
    segment: lower(`${c.segment.hint} ${masked.slice(c.segment.start, c.segment.end)}`),
    before,
    after,
    hint: lower(hint),
  };
}

function near(ctx: Ctx, re: RegExp, nb: number, na: number): boolean {
  const text = `${ctx.before.slice(-nb).join(" ")} @@ ${ctx.after.slice(0, na).join(" ")}`;
  return re.test(text);
}

/** A rate concept (slippage, FX, ...) near the literal that is not negated ("zero chargebacks"). */
function conceptNear(ctx: Ctx, nb: number, na: number): string | null {
  const words = [...ctx.before.slice(-nb), "@@", ...ctx.after.slice(0, na)];
  const text = words.join(" ");
  CONCEPT.lastIndex = 0;
  for (let m = CONCEPT.exec(text); m; m = CONCEPT.exec(text)) {
    const pre = text.slice(Math.max(0, m.index - 24), m.index);
    const preWords = pre.split(/\s+/).slice(-4).join(" ");
    if (NEGATION.test(preWords) || /\b(?:zero|no|non)-$/.test(pre)) continue;
    return m[0];
  }
  return null;
}

function competitorIn(text: string): string | null {
  const m = COMPETITOR.exec(text);
  return m ? m[0] : null;
}

/** Payvify named, or its fee words, right next to the literal ("Payvify's 0.5%", "0.5% flat fee"). */
function payvifyBound(ctx: Ctx): boolean {
  const before = ctx.before.slice(-3).join(" ");
  const after = ctx.after.slice(0, 3).join(" ");
  return FEE_BIND_BEFORE.test(before) || FEE_BIND_AFTER.test(after);
}

/**
 * Whether another company is in play: in the literal's segment or the hint
 * (unless the literal is bound to Payvify and no other name is right next to
 * it), or elsewhere in the sentence (unless the literal is bound to Payvify
 * or its segment names Payvify). Returns the name.
 */
function competitorConflict(ctx: Ctx): string | null {
  const adjacent = competitorIn(`${ctx.before.slice(-2).join(" ")} ${ctx.after.slice(0, 2).join(" ")}`);
  const inSegment = competitorIn(ctx.segment) ?? competitorIn(ctx.hint);
  if (inSegment) return payvifyBound(ctx) && !adjacent ? null : inSegment;
  const inSentence = competitorIn(ctx.sentence);
  if (inSentence && !payvifyBound(ctx) && !/\bpayvify/.test(ctx.segment)) return inSentence;
  return null;
}

// ---------------------------------------------------------------------------
// Classification

function flagsForPercent(c: Cand): SettingsTokenFlag[] {
  const flags: SettingsTokenFlag[] = [];
  if (c.decimals === 2) flags.push("dp2");
  if (c.spaced) flags.push("sp");
  if (c.bare) flags.push("num");
  return flags;
}

function flagsForMoney(c: Cand): SettingsTokenFlag[] {
  if (c.shortSuffix) return ["short"];
  const whole = Number.isInteger(Math.round(c.value * 100) / 100) && Math.abs(c.value - Math.round(c.value)) < 1e-9;
  return c.decimals === 2 && whole ? ["dp2"] : [];
}

function flagsForUnits(c: Cand): SettingsTokenFlag[] {
  return c.decimals === 2 && Math.abs(c.value * 10 - Math.round(c.value * 10)) < 1e-9 ? ["dp2"] : [];
}

function wordFlags(numberText: string | undefined): SettingsTokenFlag[] | null {
  if (!numberText || /^\d/.test(numberText)) return [];
  if (numberText === numberText.toLowerCase()) return ["word"];
  if (/^[A-Z][a-z]+$/.test(numberText)) return ["word", "cap"];
  return null;
}

function setToken(c: Cand, name: string, arg: string | null, flags: SettingsTokenFlag[]): void {
  c.token = buildSettingsToken(name, arg, flags);
  c.review = undefined;
}

function setReview(c: Cand, reason: string): void {
  c.token = undefined;
  c.review = reason;
}

/**
 * Word distance from the literal to the nearest word matching `re`, not
 * counting a match with a conjunction in between ("the surcharge, plus the
 * 0.5% on Bitcoin": that 0.5% is not the surcharge).
 */
function distanceUnbroken(ctx: Ctx, re: RegExp): number {
  const BREAK = /^(?:plus|and|or|besides|also|as|addition|top)$/;
  let best = Infinity;
  for (let i = ctx.before.length - 1, d = 1; i >= 0; i--, d++) {
    const w = ctx.before[i].replace(/[^\w’'-]/g, "");
    if (re.test(w)) {
      best = d;
      break;
    }
    if (BREAK.test(w)) break;
  }
  for (let i = 0, d = 1; i < ctx.after.length && d < best; i++, d++) {
    const w = ctx.after[i].replace(/[^\w’'-]/g, "");
    if (re.test(w)) {
      best = d;
      break;
    }
    if (BREAK.test(w)) break;
  }
  return best;
}

function classifyFeePercent(c: Cand, ctx: Ctx, textHasWl: boolean): void {
  const fee = FEE_WORDS.test(ctx.sentence) || FEE_WORDS.test(ctx.hint) || payvifyBound(ctx);
  if (c.negative) return setReview(c, "a negative rate: no token writes the minus sign");
  const concept = conceptNear(ctx, 5, 5);
  if (concept) {
    if (fee) setReview(c, `near "${concept}": another kind of rate?`);
    return;
  }
  const rival = competitorConflict(ctx);
  if (rival) {
    if (fee) setReview(c, `another company in the sentence ("${rival}")`);
    return;
  }
  const before = ctx.before.slice(-3).join(" ");
  const after = ctx.after.slice(0, 3).join(" ");
  const wlHere = WL.test(ctx.sentence) || WL.test(ctx.segment);
  if (wlHere || textHasWl || WL.test(ctx.hint)) {
    // White-label is discussed: "the standard 0.5%" is the fee, "an extra
    // 0.5%" or "+0.5%" the surcharge; otherwise the nearer wording decides.
    const extra = EXTRA_BEFORE.test(before) || EXTRA_AFTER.test(after);
    if (STANDARD_BEFORE.test(before) && !extra) return setToken(c, "fee_percent", null, flagsForPercent(c));
    if (extra) {
      if (wlHere) return setToken(c, "wl_surcharge", null, flagsForPercent(c));
      return setReview(c, "an extra percentage where white-label is discussed: the surcharge or the fee?");
    }
    if (wlHere) {
      const dWl = distanceUnbroken(ctx, /^(?:white-?label\w*|whitelabel|surcharges?|brand-owned)$/i);
      const dFee = distanceUnbroken(ctx, /^(?:fees?|router|routing|protocol|platform|standard|payvifyrouter)$/i);
      if (dWl < dFee) return setToken(c, "wl_surcharge", null, flagsForPercent(c));
      if (dFee < dWl) return setToken(c, "fee_percent", null, flagsForPercent(c));
      return setReview(c, "white-label surcharge or platform fee?");
    }
  }
  if (!fee) return setReview(c, "no fee wording in the sentence");
  setToken(c, "fee_percent", null, flagsForPercent(c));
}

function classifyNetPercent(c: Cand, ctx: Ctx): void {
  if (NET_EXCLUDE.test(ctx.sentence)) return;
  const net = NET_WORDS.test(ctx.sentence) || NET_WORDS.test(ctx.hint);
  if (c.negative) return setReview(c, "a negative rate: no token writes the minus sign");
  const concept = conceptNear(ctx, 4, 4);
  if (concept) {
    if (net) setReview(c, `near "${concept}": another kind of rate?`);
    return;
  }
  const rival = competitorConflict(ctx);
  if (rival) {
    if (net) setReview(c, `another company in the sentence ("${rival}")`);
    return;
  }
  if (!net) return setReview(c, "no payout or fee wording in the sentence");
  setToken(c, "net_percent", null, flagsForPercent(c));
}

function classifyAffiliatePercent(c: Cand, ctx: Ctx): void {
  const aff = AFFILIATE.test(ctx.sentence) || AFFILIATE.test(ctx.hint);
  if (!aff || c.negative) return;
  if (AFFILIATE_EXCLUDE.test(`${ctx.before.slice(-4).join(" ")} ${ctx.after.slice(0, 4).join(" ")}`)) {
    return setReview(c, "affiliate sentence, but the 20% may be something else");
  }
  const rival = competitorConflict(ctx);
  if (rival) return setReview(c, `another company in the sentence ("${rival}")`);
  setToken(c, "affiliate_share", null, flagsForPercent(c).filter((f) => f !== "dp2"));
}

function classifyOnePercent(c: Cand, ctx: Ctx): void {
  if ((!WL.test(ctx.sentence) && !WL.test(ctx.segment) && !WL.test(ctx.hint)) || c.negative) return;
  const rival = competitorConflict(ctx);
  if (rival) return setReview(c, `another company in the sentence ("${rival}")`);
  if (near(ctx, /\b(?:total|combined|together|altogether|in all|until|while|below|under|before|plus)\b/, 6, 6)) {
    return setToken(c, "wl_total_percent", null, flagsForPercent(c).filter((f) => f !== "dp2"));
  }
  setReview(c, "white-label sentence: is 1% the fee plus the surcharge?");
}

function classifyBps(c: Cand, ctx: Ctx): void {
  const fee = FEE_WORDS.test(ctx.sentence) || NET_WORDS.test(ctx.sentence) || FEE_WORDS.test(ctx.hint);
  const rival = competitorConflict(ctx);
  const concept = conceptNear(ctx, 4, 4);
  if (rival || concept) {
    if (fee) setReview(c, rival ? `another company in the sentence ("${rival}")` : `near "${concept}"`);
    return;
  }
  if (!fee) return setReview(c, "no fee wording in the sentence");
  setToken(c, c.cls === "fee_bps" ? "fee_bps" : "net_bps", null, []);
}

function classifyDuration(c: Cand, ctx: Ctx): void {
  const win = INVOICE_WINDOW.test(ctx.sentence) || INVOICE_WINDOW.test(ctx.hint);
  if (!win) return;
  const local = `${ctx.before.slice(-8).join(" ")} @@ ${ctx.after.slice(0, 8).join(" ")}`;
  const excluded =
    DURATION_EXCLUDE.exec(local)?.[0] ??
    (ctx.before[ctx.before.length - 1] === "every" ? "every" : ctx.after[0]?.startsWith("ago") ? "ago" : null);
  if (excluded) return setReview(c, `invoice sentence, but near "${excluded}"`);
  const rival = competitorConflict(ctx);
  if (rival) return setReview(c, `another company in the sentence ("${rival}")`);
  if (c.cls === "half_hour") return setReview(c, "no token writes \"half an hour\": reword with {{invoice_expiry}} by hand");
  if (c.numberText !== "30") return setReview(c, "spelled-out \"thirty\": no token writes it");
  if (c.nounCase === "upper") return setReview(c, "upper-case unit: no token writes it");
  if (c.abbreviated) return setReview(c, "abbreviated unit (\"min\"): no token writes it");
  const flags: SettingsTokenFlag[] = [];
  if (c.adjectival) flags.push("adj");
  if (c.nounCase === "title") flags.push("title");
  setToken(c, "invoice_expiry", null, flags);
}

function classifyCount(c: Cand, ctx: Ctx): void {
  const rival = competitorIn(ctx.segment) ?? competitorIn(ctx.hint);
  if (rival && !/\bpayvify/.test(ctx.segment)) return setReview(c, `another company in the sentence ("${rival}")`);
  const flags = wordFlags(c.numberText);
  if (!flags) return setReview(c, "no token writes this number form");
  const name = c.countKind === "network" ? "network_count" : c.countKind === "coin" ? "coin_count" : "rail_count";
  if (c.countKind === "rail" && flags.length) return setReview(c, "no token writes this number form");
  setToken(c, name, null, flags);
}

function networksNamed(sentenceText: string): SettingsTextNetwork[] {
  return SETTINGS_TEXT_NETWORKS.filter((net) => NETWORK_NAMES[net].test(sentenceText));
}

function classifyBlocks(c: Cand, ctx: Ctx, sentenceRaw: string): void {
  const nets = networksNamed(sentenceRaw);
  const matching = nets.filter((net) => W.confirmations[net] === c.value);
  if (matching.length === 0) return;
  const after = ctx.after.slice(0, 6).join(" ");
  const local = `${ctx.before.slice(-6).join(" ")} @@ ${after}`;
  if (nets.length !== 1) return setReview(c, `the sentence names ${nets.length} networks`);
  if (c.noun === "block" && /^confirmations?\b/.test(after)) {
    return setReview(c, "\"N block confirmations\": no token keeps the plural right");
  }
  const excluded = BLOCK_EXCLUDE.exec(local);
  if (excluded) return setReview(c, `near "${excluded[0]}": not the confirmations Payvify waits for?`);
  const clauseAfter = (c.afterText ?? "").split(/[.;]\s|\n/)[0];
  const clauseBefore = (c.beforeText ?? "").split(/[.;]\s|\n/).pop() ?? "";
  if (DURATION_WORDS.test(clauseAfter) || DURATION_WORDS.test(clauseBefore)) {
    return setReview(c, "a time derived from the block count follows: it would not change with it");
  }
  if (!BLOCK_POSITIVE.test(ctx.sentence) && c.noun === "block") return setReview(c, "no confirmation wording in the sentence");
  if (c.nounCase === "upper") return setReview(c, "upper-case noun: no token writes it");
  const net = nets[0];
  const flags: SettingsTokenFlag[] = [];
  const wf = wordFlags(c.numberText);
  if (!wf) return setReview(c, "no token writes this number form");
  flags.push(...wf.filter((f) => f !== "cap"));
  if (c.adjectival) flags.push("adj");
  if (c.nounCase === "title") flags.push("title");
  else if (wf.includes("cap")) flags.push("cap");
  if (c.noun === "block") setToken(c, "blocks", net, flags);
  else setToken(c, "confirmations", net, ["noun", ...flags]);
}

// ---------------------------------------------------------------------------
// Money and arithmetic

const P_FEE = W.feePercent / 100;
const P_WL = W.whitelabelSurchargePercent / 100;
const P_AFF = W.affiliateSharePercent / 100;

function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * True for a base an example would use: 10, 250, 1,000, 12,400, 60,000 (a
 * whole number of at least 10 with at most three significant digits).
 */
function isRound(x: number): boolean {
  if (!(x >= 10) || !Number.isFinite(x)) return false;
  const v = Math.round(x * 1e6) / 1e6;
  if (!Number.isInteger(v)) return false;
  return String(v).replace(/0+$/, "").length <= 3;
}

function amountArg(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

interface Relation {
  name: "fee_of" | "net_of" | "wl_fee_of" | "affiliate_of" | "fee_units" | "net_units";
  base: Cand;
}

function relationsFor(r: Cand, amounts: Cand[], masked: string): Relation[] {
  const out: Relation[] = [];
  for (const a of amounts) {
    if (a === r || a.negative || a.cents || !(a.value > r.value) || a.cls !== r.cls) continue;
    if (r.cls === "units" && a.unit !== r.unit) continue;
    // A range or a list ("$50 to $10,000", "$5 or $1,000") is not arithmetic.
    const between = masked.slice(Math.min(r.end, a.end), Math.max(r.start, a.start));
    if (/^\s*(?:to|through|or|and|[–—-]|up to|\/)\s*$/i.test(between)) continue;
    if (r.cls === "money") {
      if (approxEqual(a.value * P_FEE, r.value)) out.push({ name: "fee_of", base: a });
      if (approxEqual(a.value * P_WL, r.value)) out.push({ name: "wl_fee_of", base: a });
      if (approxEqual(a.value * (1 - P_FEE), r.value)) out.push({ name: "net_of", base: a });
      if (approxEqual(a.value * P_FEE * P_AFF, r.value)) out.push({ name: "affiliate_of", base: a });
    } else {
      if (approxEqual(a.value * P_FEE, r.value)) out.push({ name: "fee_units", base: a });
      if (approxEqual(a.value * (1 - P_FEE), r.value)) out.push({ name: "net_units", base: a });
    }
  }
  return out;
}

function baseLike(masked: string, c: Cand): boolean {
  const after = masked.slice(c.end, c.end + 40).toLowerCase();
  const before = masked.slice(Math.max(c.sentence.start, c.start - 30), c.start).toLowerCase();
  return BASE_AFTER.test(after) || BASE_BEFORE.test(before);
}

/** Money settings that are not arithmetic: thresholds and invoice limits. */
function classifySettingMoney(c: Cand, ctx: Ctx): void {
  if (c.negative) return;
  const v = c.value;
  const local = `${ctx.before.slice(-8).join(" ")} @@ ${ctx.after.slice(0, 8).join(" ")}`;
  if (v === W.whitelabelFreeThresholdUsd && (WL.test(ctx.sentence) || WL.test(ctx.hint))) {
    if (/\b(?:free|threshold|waived?|until|once|after|from|above|below|under|settled|volume|reach\w*|over)\b/.test(local)) {
      c.isSetting = true;
      return setToken(c, "wl_free_threshold", null, flagsForMoney(c));
    }
    return setReview(c, "white-label sentence: is $20,000 the free threshold?");
  }
  if (v === W.maxInvoiceUsd && c.shortSuffix !== "k") {
    if (MAX_WORDS.test(local) && (AMOUNT_WORDS.test(ctx.sentence) || AMOUNT_WORDS.test(ctx.hint))) {
      c.isSetting = true;
      return setToken(c, "max_invoice", null, flagsForMoney(c));
    }
    if (MAX_WORDS.test(local)) return setReview(c, "a maximum: is it the largest invoice?");
    return;
  }
  if (v === W.affiliateMinPayoutUsd && (AFFILIATE.test(ctx.sentence) || AFFILIATE.test(ctx.hint))) {
    if (PAYOUT.test(local) || /\bpayouts?\b|\bthreshold\b|\bminimum\b/.test(ctx.sentence)) {
      c.isSetting = true;
      return setToken(c, "affiliate_min_payout", null, flagsForMoney(c));
    }
    return setReview(c, "affiliate sentence: is $10 the minimum payout?");
  }
}

function classifyMinInvoice(c: Cand, ctx: Ctx): void {
  if (c.negative || c.value !== W.minInvoiceUsd || c.token) return;
  const local = `${ctx.before.slice(-6).join(" ")} @@ ${ctx.after.slice(0, 6).join(" ")}`;
  if (!MIN_WORDS.test(local)) return;
  if (SMALL_AMOUNT_EXCLUDE.test(local)) return;
  const rival = competitorConflict(ctx);
  if (rival) return setReview(c, `another company in the sentence ("${rival}")`);
  if (!(AMOUNT_WORDS.test(ctx.sentence) || AMOUNT_WORDS.test(ctx.hint))) {
    return setReview(c, "a minimum of $0.50, but of what?");
  }
  if (/\bfrom\b/.test(local) && !/\bminimum\b|\bmin\b|\bat least\b|\bsmallest\b|\blowest\b|\bas low as\b|\bdown to\b|\bstarting\b|\bup to\b|\bto \$/.test(local)) {
    return setReview(c, "\"from $0.50\": the smallest invoice?");
  }
  c.isSetting = true;
  setToken(c, "min_invoice", null, flagsForMoney(c));
}

// ---------------------------------------------------------------------------

function contextSnippet(text: string, start: number, end: number): string {
  const a = Math.max(0, start - 50);
  const b = Math.min(text.length, end + 50);
  return `${a > 0 ? "..." : ""}${text.slice(a, b)}${b < text.length ? "..." : ""}`.replace(/\s+/g, " ").trim();
}

/**
 * Converts the literal statements of the WRITTEN settings in `text` into
 * tokens (see the module comment). Pure; never throws.
 */
export function tokenizeSettingsLiterals(text: string, options: SettingsTokenizeOptions = {}): SettingsTokenizeResult {
  const empty: SettingsTokenizeResult = { text, converted: [], review: [] };
  if (!text || !/\d|nine|eleven|thirty|half/i.test(text)) return empty;
  try {
    return tokenize(text, options);
  } catch (err) {
    return {
      text,
      converted: [],
      review: [{ literal: "", context: contextSnippet(text, 0, 0), reason: `tokenizer error: ${String(err)}`, index: 0 }],
    };
  }
}

function tokenize(text: string, options: SettingsTokenizeOptions): SettingsTokenizeResult {
  // A hint describes a short string (a label, a table value); a long text
  // carries its own context, and a title next to it would only add noise.
  const hint = text.length <= 300 ? (options.hint ?? "") : "";
  const masked = maskProtected(text);
  const sentences = splitSentences(masked);
  const cands = findCandidates(masked, sentences);
  if (cands.length === 0) return { text, converted: [], review: [] };
  const textHasWl = WL.test(lower(masked));

  const ctxOf = new Map<Cand, Ctx>();
  for (const c of cands) ctxOf.set(c, contextFor(masked, c, hint));

  // 1. Values that are settings by themselves.
  for (const c of cands) {
    const ctx = ctxOf.get(c)!;
    switch (c.cls) {
      case "fee_pct":
        classifyFeePercent(c, ctx, textHasWl);
        break;
      case "net_pct":
        classifyNetPercent(c, ctx);
        break;
      case "aff_pct":
        classifyAffiliatePercent(c, ctx);
        break;
      case "one_pct":
        classifyOnePercent(c, ctx);
        break;
      case "fee_bps":
      case "net_bps":
        classifyBps(c, ctx);
        break;
      case "duration":
      case "half_hour":
        classifyDuration(c, ctx);
        break;
      case "count":
        classifyCount(c, ctx);
        break;
      case "count_hint":
        if (/\bpayvify|\bnetworks?\b|\bcoins?\b|\bchains?\b|\bcheckout\b|\bpay\b/.test(ctx.sentence)) {
          setReview(c, "a count of networks, coins or pairs? No token pairs with this noun");
        }
        break;
      case "blocks":
        classifyBlocks(c, ctx, text.slice(c.sentence.start, c.sentence.end));
        break;
      case "money":
        classifySettingMoney(c, ctx);
        break;
      default:
        break;
    }
  }

  // 2. Arithmetic: amounts derived from another amount in the same sentence.
  const bySentence = new Map<Sentence, Cand[]>();
  for (const c of cands) {
    const list = bySentence.get(c.sentence) ?? [];
    list.push(c);
    bySentence.set(c.sentence, list);
  }
  for (const [, list] of bySentence) {
    const amounts = list.filter((c) => c.cls === "money" || c.cls === "units");
    const percents = list.filter((c) => c.cls === "fee_pct" || c.cls === "net_pct" || c.cls === "fee_bps" || c.cls === "net_bps");
    for (const r of amounts) {
      if (r.token || r.negative) continue;
      const ctx = ctxOf.get(r)!;
      let rels = relationsFor(r, amounts, masked);
      if (rels.length === 0) continue;
      const wlNear = near(ctx, WL, 6, 6);
      const affSentence = AFFILIATE.test(ctx.sentence);
      rels = rels.filter((rel) => {
        if (rel.name === "wl_fee_of") return wlNear;
        if (rel.name === "fee_of") return !wlNear;
        if (rel.name === "affiliate_of") return affSentence;
        return true;
      });
      const distinct = new Map(rels.map((rel) => [`${rel.name}:${rel.base.value}`, rel]));
      if (distinct.size === 0) continue;
      for (const rel of distinct.values()) rel.base.isBase = true;
      r.linkedTo = [...percents, ...[...distinct.values()].map((rel) => rel.base)];
      if (distinct.size > 1) {
        setReview(r, `derived amount, but from which: ${[...distinct.keys()].join(", ")}?`);
        continue;
      }
      const rel = [...distinct.values()][0];
      if (r.cents) {
        setReview(r, `matches ${rel.name} of ${text.slice(rel.base.start, rel.base.end)}, but no token writes an amount in cents`);
        continue;
      }
      const isFeeSide = rel.name === "fee_of" || rel.name === "wl_fee_of" || rel.name === "affiliate_of" || rel.name === "fee_units";
      if (r.value === W.feeLimitUsd && LIMIT_WORDS.test(`${ctx.before.slice(-8).join(" ")} ${ctx.after.slice(0, 8).join(" ")}`)) {
        setReview(r, "the fee-balance limit? Use {{fee_limit}} (and {{fee_limit_sales}}) by hand");
        continue;
      }
      if (rel.base.isSetting || (rel.base.token && !rel.base.token.startsWith("{{fee_of") && !rel.base.token.startsWith("{{net_of"))) {
        setReview(r, `derived from ${text.slice(rel.base.start, rel.base.end)}, itself a setting: no token follows both`);
        continue;
      }
      const rival = competitorConflict(ctx);
      if (rival) {
        setReview(r, `matches the fee arithmetic, but another company is in the sentence ("${rival}")`);
        continue;
      }
      const nearRe = isFeeSide ? FEE_NEAR : NET_NEAR;
      if (!near(ctx, nearRe, 5, 4) && !nearRe.test(ctx.hint)) {
        setReview(r, `matches ${rel.name} of ${text.slice(rel.base.start, rel.base.end)}, but no ${isFeeSide ? "fee" : "payout"} wording next to it`);
        continue;
      }
      const flags = r.cls === "money" ? flagsForMoney(r) : flagsForUnits(r);
      setToken(r, rel.name, amountArg(rel.base.value), flags);
    }
  }

  // 3. The smallest invoice ($0.50), after arithmetic ("the fee on $100 is $0.50").
  for (const c of cands) if (c.cls === "money" && !c.token && !c.review) classifyMinInvoice(c, ctxOf.get(c)!);

  // 4. The fee-balance limit is converted by hand only.
  for (const c of cands) {
    if (c.cls !== "money" || c.token || c.review || c.negative || c.value !== W.feeLimitUsd) continue;
    const ctx = ctxOf.get(c)!;
    if (LIMIT_WORDS.test(`${ctx.before.slice(-8).join(" ")} ${ctx.after.slice(0, 8).join(" ")}`) && /fee|pause|balance|limit/.test(ctx.sentence)) {
      setReview(c, "the fee-balance limit? Use {{fee_limit}} by hand");
    }
  }

  // 5. Every token must give back the literal at the WRITTEN values.
  for (const c of cands) {
    if (!c.token) continue;
    const literal = text.slice(c.repStart, c.repEnd);
    if (renderSettingsToken(c.token, W) !== literal) setReview(c, `no token writes "${literal}" exactly (tried ${c.token})`);
  }

  // 6. Consistency inside a sentence: no converted rate next to an amount
  //    that looks derived from it (a fee, a net, a saving), next to a
  //    white-label figure that stays, or next to the affiliate share of the
  //    fee (0.1%); no converted invoice window next to another duration.
  const FEE_DEPENDENT =
    /^\{\{(?:fee_percent|net_percent|wl_surcharge|wl_total_percent|wl_free_threshold|fee_bps|net_bps|affiliate_share|fee_of|net_of|wl_fee_of|affiliate_of|fee_units|net_units)\b/;
  const rateLike = (c: Cand) => Boolean(c.token && FEE_DEPENDENT.test(c.token) && !c.isSetting);
  const SAVING_NEAR = /\b(?:save[sd]?|saving|savings|difference|cheaper|extra|lose|lost|loss|kept|keep|keeps|net|vs\.?|versus|instead)\b/;
  /** Another company named right next to an amount: the amount is theirs. */
  const competitorsAmount = (actx: Ctx) =>
    Boolean(competitorIn(`${actx.before.slice(-4).join(" ")} @@ ${actx.after.slice(0, 4).join(" ")}`));
  /** An amount that may be computed from the fee and stays as it is. */
  const strayFor = (r: Cand, list: Cand[], tableRow: boolean): Cand | undefined =>
    list.find((a) => {
      if (a === r || (a.cls !== "money" && a.cls !== "units") || a.token || a.isSetting || a.isBase) return false;
      if (a.review && /fee-balance limit/.test(a.review)) return false;
      const actx = ctxOf.get(a)!;
      if (competitorsAmount(actx) || (tableRow && competitorIn(actx.segment))) return false;
      if (baseLike(masked, a)) return false;
      const signed = a.negative || masked[a.start - 1] === "+";
      if (tableRow && a.segment !== r.segment) return signed || near(actx, SAVING_NEAR, 3, 3);
      if (a.cents) return near(actx, FEE_NEAR, 3, 2) && !/\b(?:under|below|less|over|about)\b/.test(actx.before.slice(-2).join(" "));
      return tableRow || signed || isRound(a.value / P_FEE) || isRound(a.value / (1 - P_FEE)) || near(actx, SAVING_NEAR, 3, 3);
    });
  for (const [, list] of bySentence) {
    const tableRow = masked.slice(list[0].sentence.start, list[0].sentence.end).trim().startsWith("|");
    for (const r of list.filter(rateLike)) {
      const stray = strayFor(r, list, tableRow);
      if (stray) {
        setReview(r, `${text.slice(stray.start, stray.end)} next to it may be derived from the fee and would not follow it`);
        continue;
      }
      const wlStray = list.find(
        (a) =>
          !a.token &&
          a.segment === r.segment &&
          (a.cls === "one_pct" || (a.cls === "money" && a.value === W.whitelabelFreeThresholdUsd && !a.negative))
      );
      if (wlStray) {
        setReview(r, `${text.slice(wlStray.start, wlStray.end)} next to it stays as it is (a white-label figure without white-label wording)`);
        continue;
      }
      const derivedPct = list.find((a) => a.cls === "derived_pct");
      if (derivedPct && /^\{\{(?:affiliate_share|fee_percent)\b/.test(r.token ?? "")) {
        setReview(r, `${text.slice(derivedPct.start, derivedPct.end)} in the same sentence is derived from it and would not follow it`);
      }
    }
    const window = list.find((c) => c.token?.startsWith("{{invoice_expiry"));
    const otherDuration = list.find((c) => c.cls === "other_duration" || (c.cls === "duration" && !c.token));
    if (window && otherDuration) {
      for (const c of list) {
        if (c.token?.startsWith("{{invoice_expiry")) {
          setReview(c, `${text.slice(otherDuration.start, otherDuration.end)} in the same sentence may be derived from the window`);
        }
      }
    }
  }

  // 7. All or nothing for literals tied by arithmetic: when one of them stays
  //    as it is, so do the others (else the sentence would contradict itself).
  const groups: Cand[][] = [];
  for (const r of cands) if (r.linkedTo) groups.push([r, ...r.linkedTo]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const group of groups) {
      const stays = group.find((m) => m.review && !m.token);
      if (!stays) continue;
      for (const m of group) {
        if (!m.token) continue;
        setReview(m, `tied by arithmetic to ${text.slice(stays.start, stays.end)}, which stays as it is`);
        changed = true;
      }
    }
  }

  // 7b. A worked example spans a paragraph, a list or a table: when a figure
  //     in it that depends on the fee stays as it is (or one may be derived
  //     and stays), the other fee-dependent conversions in it stay too.
  const ARITHMETIC_REVIEW =
    /derived|tied by arithmetic|no token writes|fee plus the surcharge|free threshold\?|^matches |negative rate|surcharge or (?:the|platform) fee/;
  // Blocks are separated by blank lines; a block ending with ":" introduces
  // the next one (a table or a list) and belongs with it.
  const blockStarts: number[] = [0];
  for (let i = masked.indexOf("\n\n"); i >= 0; i = masked.indexOf("\n\n", i + 2)) {
    const prev = masked.slice(blockStarts[blockStarts.length - 1], i).trimEnd();
    if (!prev.endsWith(":")) blockStarts.push(i + 2);
  }
  const blockOf = (index: number) => {
    let b = 0;
    while (b + 1 < blockStarts.length && blockStarts[b + 1] <= index) b++;
    return String(b);
  };
  const byBlock = new Map<string, Cand[]>();
  for (const c of cands) {
    const key = blockOf(c.start);
    const list = byBlock.get(key) ?? [];
    list.push(c);
    byBlock.set(key, list);
  }
  for (const [, list] of byBlock) {
    const dependent = list.filter((c) => c.token && FEE_DEPENDENT.test(c.token));
    if (dependent.length === 0) continue;
    let cause = list.find((c) => !c.token && c.review && ARITHMETIC_REVIEW.test(c.review));
    if (!cause) {
      // An amount that looks computed from the fee, with fee wording next to it.
      cause = list.find((a) => {
        if ((a.cls !== "money" && a.cls !== "units") || a.token || a.isSetting || a.isBase || a.review) return false;
        const actx = ctxOf.get(a)!;
        if (competitorsAmount(actx) || baseLike(masked, a)) return false;
        const derivedLooking = a.cents || isRound(a.value / P_FEE) || isRound(a.value / (1 - P_FEE));
        return derivedLooking && (near(actx, FEE_NEAR, 4, 3) || near(actx, NET_NEAR, 4, 3) || near(actx, SAVING_NEAR, 3, 3));
      });
    }
    if (!cause) continue;
    for (const c of dependent) {
      setReview(c, `part of an example whose figure ${text.slice(cause.start, cause.end)} stays as it is`);
    }
  }

  // 8. Write the tokens.
  const converted: SettingsTokenConversion[] = [];
  const review: SettingsTokenReview[] = [];
  let out = "";
  let at = 0;
  for (const c of cands) {
    if (c.token) {
      out += text.slice(at, c.repStart) + c.token;
      at = c.repEnd;
      converted.push({
        token: c.token,
        literal: text.slice(c.repStart, c.repEnd),
        context: contextSnippet(text, c.start, c.end),
        index: c.repStart,
      });
    } else if (c.review) {
      review.push({ literal: text.slice(c.start, c.end), context: contextSnippet(text, c.start, c.end), reason: c.review, index: c.start });
    }
  }
  out += text.slice(at);

  // The invariant: at the WRITTEN values the result renders exactly as the
  // input does (the input may hold tokens already).
  if (converted.length > 0 && applySettingsText(out, W) !== applySettingsText(text, W)) {
    return {
      text,
      converted: [],
      review: [
        ...review,
        ...converted.map((c) => ({ literal: c.literal, context: c.context, reason: "internal check failed: left as it is", index: c.index })),
      ],
    };
  }
  return { text: out, converted, review };
}
