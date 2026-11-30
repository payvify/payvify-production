import type { VerticalGuideBody } from "../types";

const guide: VerticalGuideBody = {
  slug: "telegram-discord-paid-community-crypto-payments",
  title: "Sell paid access to a Telegram group or Discord role with crypto payments",
  subtitle:
    "Build a small bot that creates a Payvify invoice when someone asks to join, verifies the signed webhook, grants a single-use Telegram invite link or a Discord role, and removes access when the paid period ends.",
  meta_title: "Paid Telegram and Discord Access With Crypto | Payvify",
  meta_description:
    "Build a bot that sells paid Telegram group or Discord role access for crypto: Payvify invoices, signed webhooks, one-time invite links and renewals.",
  difficulty_level: "intermediate",
  learning_track: "developers",
  track_order: 6,
  estimated_minutes: 45,
  prerequisites: [
    "A Payvify account with a store for the community, its API key (pvf_live_...) and its webhook secret",
    "A private Telegram supergroup or channel, or a Discord server where you can create and reorder roles",
    "A server running a current Node.js LTS release (fetch is built in) with a public HTTPS URL for webhooks",
    "A database for members, paid-until dates and processed invoice ids",
    "A second wallet, not your payout wallet, with a few dollars of USDC on Base or Solana and a little ETH or SOL for network fees",
  ],
  key_takeaways: [
    "Payvify has no built-in Telegram or Discord bot: you run a small bot that creates invoices through the REST API and grants access only when a signed invoice.paid webhook arrives.",
    "Check X-Payvify-Signature against the raw body with a constant-time comparison before trusting anything, and record each processed invoice_id so a retried delivery never grants access twice.",
    "On Telegram, send the buyer a private invite link with member_limit 1 and a short expire_date; on Discord, add the paid role through the member roles endpoint, with the bot's role placed above it.",
    "There are no automatic debits: store a paid-until date, send a renewal invoice a few days before it passes, and remove access when it lapses. Refunds are new payments from your own wallet.",
  ],
  intro_markdown: `A paid community sells one thing: access. That makes it a good fit for an invoice-and-webhook integration, because code can grant access the moment a payment is final and take it away when the paid period ends. This guide is for developers and community owners who can run a small Node.js service. It covers selling entry to a private Telegram group or channel, or a role that opens members-only channels on a Discord server.

Payvify has no built-in Telegram or Discord bot. You run a small bot of your own that talks to two APIs: the Payvify REST API, to create invoices and receive signed webhooks, and the Telegram Bot API or the Discord API, to grant and remove access. Customers pay from their own wallet straight to your payout address. Payvify never holds the funds and charges {{fee_percent}} per payment, with no monthly fee and no setup fee.

The flow you will build:

1. A user sends \`/join\` to your bot.
2. The bot creates a Payvify invoice and sends the user its payment link privately.
3. The user pays on the hosted payment page from their own wallet.
4. When the payment is final, Payvify sends a signed \`invoice.paid\` webhook to your server.
5. The bot verifies the signature, records the invoice and grants access: a single-use invite link on Telegram, or the paid role on Discord.
6. A scheduled job sends renewal invoices before access ends and removes members whose paid period has lapsed.

Every step ends with a check you can run before moving on, and Step 7 tests the whole flow with a $1 payment of your own before any buyer pays. Keep the [API documentation](/docs) open while you work. Access to a community is a digital product, so [crypto payments for digital products](/solutions/digital-products) covers the wider business case.`,
  steps: [
    {
      step_number: 1,
      title: "Create a store, copy its keys and add payout addresses",
      body_markdown: `In the Payvify dashboard, create a store for the community. Each store has its own API key and webhook secret, so a store per community keeps each community's keys and invoices separate.

Copy two values to the server that will run your bot:

- The store API key, which starts with \`pvf_live_\`. The bot sends it in the \`X-Payvify-Key\` header to create invoices.
- The webhook secret. The bot uses it to check the \`X-Payvify-Signature\` header on every webhook.

Treat both like passwords. Keep them in environment variables, never in source code, chat messages, screenshots or logs. Payvify encrypts API keys and webhook secrets at rest with AES-256-GCM, but the copy on your server is yours to protect.

Next, add a payout address for each network you want to accept. Payments go straight to these addresses, so use wallets you control; if self-custody is new to you, read [how to set up a non-custodial wallet](/guides/what-is-non-custodial-wallet-setup-guide) first. Payvify checks each address for format and checksum before saving it. When an invoice does not fix the coin and network, the buyer picks one on the hosted payment page from the networks you have added.

For a fixed monthly price, stablecoins are the simplest choice. [USDC](/accept/usdc) and [USDT](/accept/usdt) on Base, Polygon, Arbitrum One and BNB Smart Chain go through the PayvifyRouter contract, which sends {{net_percent}} to you and {{fee_percent}} to Payvify in the same transaction. On Bitcoin, Litecoin, Dogecoin and TRON, and for ETH, POL and BNB sent as native coins, the full payment reaches you and the {{fee_percent}} is added to your fee balance. When that balance reaches {{fee_limit}}, those methods pause until you pay it in USDC or USDT from the dashboard.

Make sure Base or Solana is among the networks you add, because Step 7 tests the whole flow with a $1 USDC payment on one of them. Finally, turn on two-factor authentication: with 2FA on, changing a payout wallet needs a one-time code.`,
      verification:
        "The store lists a payout address for every network you plan to accept, including Base or Solana for the Step 7 test, and your server reads the API key and webhook secret from environment variables that are not in your repository.",
    },
    {
      step_number: 2,
      title: "Set up your bot on Telegram or Discord",
      body_markdown: `Payvify does not run a bot for you, so this step creates yours. Follow the part for your platform.

**On Telegram:**

1. Open a chat with @BotFather, send \`/newbot\`, and choose a name and a username that ends in "bot". BotFather replies with the bot token.
2. Use a supergroup or a channel for the paid space. The Bot API documents \`unbanChatMember\`, which Step 6 uses, for supergroups and channels.
3. Add the bot to the private group or channel as an administrator allowed to invite users via links and to ban users (\`can_invite_users\` and \`can_restrict_members\` in the Bot API). Give it no other rights.
4. Note the chat id of the group or channel. For groups and channels it is a negative number, and it appears in the updates your bot receives from that chat.

A bot cannot start a conversation, so buyers open a private chat with your bot first. That chat is where the bot sends payment links and invite links.

**On Discord:**

1. In the Developer Portal, create an application with a bot user and copy the bot token.
2. Create an install link with the \`bot\` and \`applications.commands\` scopes and the Manage Roles permission, and add the bot to your server with it.
3. Create the paid role, and make the members-only channels private to that role.
4. In Server Settings, open Roles and drag the bot's role above the paid role. A bot can only grant roles that sit below its own highest role.
5. Turn on Developer Mode in Discord's advanced settings, then copy the server id and the paid role id.

Buyers must already be members of the server, for example through a free lobby channel, because the role endpoint changes the roles of existing members.

Keep every token and id in environment variables. The code in the next steps reads these names:

\`\`\`bash
PAYVIFY_API_KEY=pvf_live_...
PAYVIFY_WEBHOOK_SECRET=...
PAYVIFY_CALLBACK_URL=https://bot.example.com/payvify/webhook
PRICE_USD=15
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=-100...
DISCORD_BOT_TOKEN=...
DISCORD_GUILD_ID=...
DISCORD_PAID_ROLE_ID=...
\`\`\`

Anyone with a bot token controls the bot. If one leaks, generate a new token in BotFather or the Developer Portal and update the variable.`,
      verification:
        "On Telegram, the group's administrator list shows the bot with the invite and ban rights. On Discord, the bot appears in the member list and its role sits above the paid role.",
    },
    {
      step_number: 3,
      title: "Create an invoice when someone asks to join",
      body_markdown: `When a user sends \`/join\`, the bot creates an invoice for that user and replies with the payment link. Check your database first. If the user already has access, offer a renewal instead. If they have a pending invoice, look it up with \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` and resend the same link while its status is \`pending\`.

The request carries your API key in \`X-Payvify-Key\`, an \`amount\` and an \`order_id\` that you generate and never reuse. Put the platform and the user id in \`metadata\`: the same object comes back in the webhook, which is how the bot knows whom to let in. Keep ids as strings, because Discord ids are too large for a JavaScript number. The samples in Steps 3 to 6 belong to one Node.js module, and \`db\` stands for your own storage layer.

\`\`\`js
import crypto from "node:crypto";

const PRICE_USD = Number(process.env.PRICE_USD); // per 30 days; 1 during the Step 7 test

// Call from your /join and /renew command handlers.
export async function createInvoice(platform, userId) {
  const orderId = platform + "-" + userId + "-" + crypto.randomUUID();
  const res = await fetch("https://payvify.io/api/v1/invoices", {
    method: "POST",
    headers: {
      "X-Payvify-Key": process.env.PAYVIFY_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: PRICE_USD,
      amount_currency: "USD",
      order_id: orderId,
      description: "30 days of members-only access",
      callback_url: process.env.PAYVIFY_CALLBACK_URL,
      metadata: { platform: platform, user_id: String(userId) },
    }),
  });
  const invoice = await res.json();
  if (res.status === 201) {
    await db.savePending(invoice.invoice_id, orderId, platform, String(userId));
    return invoice.payment_url; // send this privately
  }
  throw new Error("Payvify " + res.status + ": " + JSON.stringify(invoice));
}
\`\`\`

A successful call returns HTTP 201 with \`invoice_id\`, \`order_id\`, \`status\` (\`pending\`), \`payment_url\` and \`expires_at\`. The code leaves out \`currency\` and \`network\`, so the buyer chooses on the hosted payment page; set both to allow only one way to pay. Coins with a market price are converted at the live rate when the buyer picks them.

Send \`payment_url\` privately: on Telegram in the user's chat with the bot, on Discord in a reply only that user can see. Invoices expire after a set window, {{invoice_expiry}} by default, so say so in the message; \`/join\` simply creates a new one. The [invoice lifecycle guide](/guides/rest-api-invoice-lifecycle-idempotent-checkout) covers the statuses in detail.`,
      verification:
        "Sending /join from a test account returns a link that starts with https://payvify.io/pay/, and your database holds a pending record with the same invoice_id and order_id.",
    },
    {
      step_number: 4,
      title: "Verify the webhook before you trust it",
      body_markdown: `When a payment is final, Payvify sends a POST with a JSON body to your \`callback_url\`. It carries two headers: \`X-Payvify-Signature: sha256=<hex>\`, where the hex is the HMAC-SHA256 of the raw body keyed with your webhook secret, and \`X-Payvify-Event: invoice.paid\`. The body includes \`event\`, \`invoice_id\`, \`order_id\`, \`status\`, \`base_amount\`, \`merchant_amount\`, \`fee_amount\`, \`currency\`, \`network\`, \`tx_hash\`, \`confirmations\`, \`metadata\` and \`paid_at\`.

Anyone can send a request to a public URL, so check the signature first, over the exact bytes you received, before you parse or act on anything. Compare it in constant time with \`crypto.timingSafeEqual\`, after checking that the lengths match, because that function throws when they differ. The signature covers the body only, so decide what to do from the signed \`event\` field, not from the header, and act only on \`invoice.paid\`.

Deliveries can repeat: failed deliveries are retried, and the delivery log in the dashboard has a resend button. Make the handler idempotent by recording each processed \`invoice_id\` under a unique key.

\`\`\`js
import express from "express"; // crypto is imported in Step 3

const app = express();

function validSignature(raw, header) {
  const expected = Buffer.from("sha256=" + crypto
    .createHmac("sha256", process.env.PAYVIFY_WEBHOOK_SECRET)
    .update(raw).digest("hex"));
  const received = Buffer.from(String(header || ""));
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

app.post("/payvify/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (validSignature(raw, req.get("X-Payvify-Signature")) === false) return res.sendStatus(401);

  const event = JSON.parse(raw.toString("utf8"));
  if (event.event === "invoice.paid" && event.status === "paid") {
    if (await db.claimInvoice(event.invoice_id)) { // false when already processed
      try {
        await grantAccess(event); // Step 5
      } catch (err) {
        await db.releaseInvoice(event.invoice_id); // so a retry can try again
        return res.sendStatus(500);
      }
    }
  }
  res.sendStatus(200);
});

app.listen(3000);
\`\`\`

\`claimInvoice\` inserts the \`invoice_id\` into a table with a unique key and returns false if it is already there. Duplicates and ignored events get 200. If granting fails, the handler releases the claim and answers 500, so a retry or a resend can finish the job. The [webhook verification guide](/guides/hmac-sha256-webhook-verification-security-guide) goes deeper.`,
      verification:
        "A request with a made-up signature gets 401, and resending a delivered webhook from the dashboard's delivery log gets 200 without a second grant.",
    },
    {
      step_number: 5,
      title: "Grant access on Telegram or Discord",
      body_markdown: `\`grantAccess\` runs once per paid invoice and takes the platform and user id from the signed \`metadata\`. If the member still has access, the payment is a renewal and only extends their paid-until date. Otherwise the bot grants access first and then sets the date.

On Telegram, the bot calls \`createChatInviteLink\` with \`member_limit\` set to 1, so only one member can join through the link at a time, and an \`expire_date\` in Unix seconds a short time ahead. The \`invite_link\` from the result goes to the buyer in their private chat with the bot, never to a public chat.

On Discord, the bot adds the paid role with \`PUT https://discord.com/api/v10/guilds/{guild_id}/members/{user_id}/roles/{role_id}\` and the header \`Authorization: Bot <token>\`. Success is HTTP 204 with an empty body. Discord asks API clients to send a \`User-Agent\` of the form \`DiscordBot (url, version)\`, and the optional \`X-Audit-Log-Reason\` header records in the server's audit log which invoice granted the role.

\`\`\`js
const TG = "https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN;
const CHAT = process.env.TELEGRAM_CHAT_ID;
const DISCORD = {
  Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN,
  "User-Agent": "DiscordBot (https://bot.example.com, 1.0)",
};
const roleUrl = (userId) => "https://discord.com/api/v10/guilds/" + process.env.DISCORD_GUILD_ID +
  "/members/" + userId + "/roles/" + process.env.DISCORD_PAID_ROLE_ID;

async function telegram(method, body) {
  const res = await fetch(TG + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (data.ok === false) throw new Error(method + ": " + data.description);
  return data.result;
}

async function grantAccess(event) {
  const { platform, user_id } = event.metadata;
  if (await db.hasActiveAccess(platform, user_id)) return db.extendPaidUntil(platform, user_id, 30);

  if (platform === "telegram") {
    // Clears a ban left by a failed removal; does nothing if the user is not banned.
    await telegram("unbanChatMember", { chat_id: CHAT, user_id: Number(user_id), only_if_banned: true });
    const link = await telegram("createChatInviteLink", {
      chat_id: CHAT,
      member_limit: 1,
      expire_date: Math.floor(Date.now() / 1000) + 3600, // one hour
      name: event.invoice_id.slice(0, 32),
    });
    await notifyUser(platform, user_id, "Your one-time invite link: " + link.invite_link);
  } else {
    const res = await fetch(roleUrl(user_id), {
      method: "PUT",
      headers: { ...DISCORD, "X-Audit-Log-Reason": "Paid invoice " + event.invoice_id },
    });
    if (res.status >= 400) throw new Error("Discord " + res.status + ": " + (await res.text()));
    await notifyUser(platform, user_id, "Payment received. The members-only channels are open to you.");
  }
  await db.extendPaidUntil(platform, user_id, 30);
}
\`\`\`

\`notifyUser\` stands for your bot library's private reply. If a call fails, \`grantAccess\` throws, the Step 4 handler answers 500, and the delivery is retried.`,
      verification:
        "After a test payment, the Telegram buyer receives a link that admits one member and stops working after an hour, or the Discord buyer has the paid role and can open the private channels.",
    },
    {
      step_number: 6,
      title: "Handle expiry, renewals and removal",
      body_markdown: `Payvify has no automatic debits. Each period is a new invoice the member pays from their own wallet, so your bot keeps time itself. Store \`paid_until\` in UTC for each member and run a scheduled job, for example every hour, that does two things.

**Renewals.** A few days before \`paid_until\`, send the member a renewal invoice made with the Step 3 code. An invoice expires after a set window, {{invoice_expiry}} by default, so offer a \`/renew\` command that creates a fresh one on demand, and record each reminder so the job sends it once. A paid renewal extends from the later of now and \`paid_until\`, so paying early never costs days.

**Removal.** When \`paid_until\` has passed, plus any grace period you announce, take access away:

- Telegram: call \`banChatMember\`, then \`unbanChatMember\` with \`only_if_banned: true\`. The ban removes the member and the unban lifts it straight away, so there is no lasting ban and they can return through a new invite link after paying. With \`only_if_banned\`, the second call does nothing to someone who is not banned.
- Discord: send \`DELETE\` to the same roles endpoint. Success is HTTP 204.

\`\`\`js
async function removeAccess(platform, userId) {
  if (platform === "telegram") {
    await telegram("banChatMember", { chat_id: CHAT, user_id: Number(userId) });
    await telegram("unbanChatMember", { chat_id: CHAT, user_id: Number(userId), only_if_banned: true });
    return;
  }
  const res = await fetch(roleUrl(userId), { method: "DELETE", headers: DISCORD });
  if (res.status === 404) return; // the member already left the server
  if (res.status >= 400) throw new Error("Discord " + res.status);
}

// Run every hour.
async function membershipJob() {
  for (const m of await db.dueForReminder(3)) await remindToRenew(m); // 3 days ahead, once
  for (const m of await db.lapsed()) {
    try {
      await removeAccess(m.platform, m.user_id);
      await db.markRemoved(m.platform, m.user_id);
    } catch (err) {
      console.error("Removal failed, retrying next run:", m.user_id, err.message);
    }
  }
}
\`\`\`

A failed removal stays on the list and runs again next time. On Telegram, a ban without its unban keeps the person out of invite links, which is why the Step 5 code clears any leftover ban before it creates a new link. The [renewal invoices guide](/guides/saas-recurring-crypto-billing-renewal-invoices) covers reminder schedules.`,
      verification:
        "Set a test member's paid_until in the past and run the job: they are removed from the Telegram group or lose the Discord role, and a paid renewal lets them back in.",
    },
    {
      step_number: 7,
      title: "Test with one small real payment, then go live",
      body_markdown: `Run the whole flow once with a small real payment before you announce the bot. Point the bot at a private test group or a test server that only you use: set \`TELEGRAM_CHAT_ID\`, or \`DISCORD_GUILD_ID\` and \`DISCORD_PAID_ROLE_ID\`, to the test space, and set \`PRICE_USD=1\`. Pay the invoice yourself with USDC on Base or Solana, from a wallet other than your payout wallet. The network fee, paid in ETH on Base or SOL on Solana, is usually under a cent, and the {{fee_percent}} Payvify fee on $1 is {{fee_of:1,cents}}. Then check each path:

1. Send \`/join\` from a second account that does not have access yet, and pay the $1 invoice on the hosted payment page.
2. Confirm the webhook arrives and passes the signature check.
3. Confirm access: the Telegram link admits one member, or the Discord role appears.
4. Check that the delivery log in the dashboard shows a 2xx response, then resend the webhook and confirm a 200 with no second grant.
5. Send a forged request like the one below and confirm it gets 401 and grants nothing.
6. Move \`paid_until\` into the past, run the job and confirm the test member is removed.

\`\`\`bash
curl -i -X POST https://bot.example.com/payvify/webhook \\
  -H "Content-Type: application/json" \\
  -H "X-Payvify-Signature: sha256=0000" \\
  -d '{"event":"invoice.paid","status":"paid","invoice_id":"forged"}'
\`\`\`

The $1 reached your own payout address minus the fee, so the only cleanup is the test member; send the money back to the paying wallet if you like. To go live, point the variables at the real group or server, set \`PRICE_USD\` to your real price, and check that the store has a payout address for every network you want to offer. Tell buyers when to expect access: the bot acts when the payment is final, which with the default settings takes seconds on the EVM networks such as [Base](/networks/base), about a second on Solana, about a minute on TRON and about 10 minutes on Bitcoin.

After launch, read the webhook delivery log in the dashboard often. A delivery without a 2xx response can mean that a buyer paid and has no access yet: fix the cause, then press resend. Payvify's Telegram notifications for payments and security events help you spot problems early.`,
      verification:
        "The $1 payment produces exactly one grant and a 2xx entry in the delivery log, the forged request gets 401, and moving paid_until into the past removes the test member.",
    },
  ],
  deep_dive_markdown: `## Running a paid community after launch

The steps above handle a single payment. Over months, the work is renewals, refunds, security, abuse and a clear split of responsibilities.

### Renewals and expiry

Payvify does not offer automatic recurring debits, so every period is a separate invoice that the member decides to pay. Expiry is the normal case, not an error, and a few rules keep it predictable:

- Store \`paid_until\` in UTC and compare it with the current UTC time.
- If you offer a grace period, announce it and apply it the same way to everyone.
- Send one or two reminders per period at most, and record each one.
- Extend from the later of now and \`paid_until\`, so early renewals stack.
- If someone pays after removal, treat them as a new member: a fresh single-use link on Telegram, the role again on Discord.

A Discord buyer who left the server before paying cannot receive the role. Ask them to rejoin, then resend the webhook from the delivery log, and your handler grants the role on that delivery.

### Refunds

On-chain payments cannot be reversed by the payer or by Payvify. A refund is a new payment you send from your own wallet, so write your policy before launch and show it before people pay, for example in the bot's \`/start\` message. When you refund:

1. Ask the member for a refund address on the same network and asset. Do not assume the address they paid from can receive funds, because it may belong to an exchange.
2. Send the refund and store its transaction hash next to the original \`invoice_id\`.
3. Remove access with the same code you use for expiry.

The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) has terms you can adapt, and the CSV export of your ledger helps with [bookkeeping and tax records](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness).

### Security

- Keep the Payvify API key, the webhook secret and the bot tokens in environment variables, and out of logs and error reports.
- Give each bot only what it needs: the invite and ban rights on Telegram, Manage Roles on Discord. Never give the Discord bot the Administrator permission, and keep its role just above the paid role rather than at the top of the list.
- Serve the callback URL over HTTPS, verify every webhook as in Step 4, and cross-check \`invoice_id\` and \`metadata\` against the pending record you saved.
- Protect the Payvify account with two-factor authentication, by authenticator app or Telegram. With 2FA on, changing a payout wallet needs a one-time code, so a stolen password alone is not enough to change where your payments go.

See the [treasury wallet security handbook](/guides/treasury-wallet-security-anti-phishing-handbook) for wallet hygiene and [Payvify security](/security) for how keys and payments are protected.

### Abuse prevention

- A Telegram invite link works for whoever opens it first. That is why it goes only to the buyer's private chat, admits one member and expires within the hour. If a buyer reports that someone else used their link, issue one replacement, log it with the invoice, and cap replacements per paid period.
- Grant access only from a verified webhook. A screenshot or an "I paid" message proves nothing; check the invoice status instead.
- One transaction cannot pay two invoices: Payvify refuses a transaction already used for another invoice.
- Rate-limit \`/join\` per user, and resend a pending invoice instead of creating a new one each time.
- Tie each membership to the platform user id stored in the invoice \`metadata\`, not to anything a user can type later.

### Compliance and your responsibilities

Payvify is non-custodial. Customers pay from their own wallets to your payout address, and Payvify never holds the funds: there is no Payvify balance, no withdrawal and nothing to freeze. Payvify checks every payment for the right token contract, the exact amount, your address and enough confirmations, and screens payout addresses and paying wallets against sanctions and known-exploit lists. Signup needs no identity documents because Payvify never holds funds; [no-KYC compliance](/no-kyc-compliance) explains the model.

The rest is yours. You are responsible for your community's own rules and moderation, for following Telegram's and Discord's terms of service, and for the laws that apply to what you sell. Depending on where you and your members are, that can include:

- consumer law: clear prices, renewal terms, cancellation and refund rights;
- tax and invoicing;
- any license your business needs, for example where paid investment or trading advice is a regulated activity;
- sanctions;
- privacy law for the user ids and payment records you store;
- age or identity checks where the law requires them.

This guide is not legal or tax advice; ask a qualified adviser where you operate.`,
  faqs: [
    {
      question: "Does Payvify include a Telegram or Discord bot?",
      answer:
        "No. Payvify has no built-in Telegram or Discord bot, so you run a small bot of your own that creates invoices through the REST API and grants access when a signed invoice.paid webhook arrives. Payvify does use Telegram for merchant notifications and two-factor codes, but those are for your account, not for managing your community.",
    },
    {
      question: "Can members be charged automatically every month?",
      answer:
        "No. Payvify does not offer pull payments or automatic recurring debits, because every payment comes from the member's own wallet. Your bot sends a renewal invoice before the paid period ends, the member pays it like the first one, and the scheduled job removes access if they do not.",
    },
    {
      question: "Which coins should a paid community accept?",
      answer:
        "Stablecoins keep a fixed price simple: USDC and USDT on Base, Polygon, Arbitrum One, BNB Smart Chain and Solana, USDT on TRON, and EURC on Base and Solana if you price in euros. Coins with a market price, such as BTC or SOL, are converted at the live rate when the buyer chooses them. Payments on Bitcoin, Litecoin, Dogecoin and TRON, and ETH, POL and BNB sent as native coins, add the {{fee_percent}} fee to your fee balance, and those methods pause when it reaches {{fee_limit}} until you pay it in USDC or USDT.",
    },
    {
      question: "How long after paying does a member get access?",
      answer:
        "The bot grants access when the webhook arrives, and Payvify sends it once the payment is final. With the default settings that takes seconds on Base, Polygon, Arbitrum One and BNB Smart Chain, about a second on Solana, about a minute on TRON, about 5 minutes on Litecoin, about 6 on Dogecoin and about 10 on Bitcoin. If a member asks in the meantime, the bot can look up the invoice, whose status is pending, confirming, paid or expired.",
    },
    {
      question: "What happens if the same webhook arrives twice?",
      answer:
        "Nothing extra, as long as the handler is idempotent. Failed deliveries are retried and the dashboard can resend a webhook, so the handler records each processed invoice_id and skips any it has already seen. It still answers 200, so the duplicate is not treated as a failed delivery.",
    },
    {
      question: "Can a member reverse a payment or get a refund?",
      answer:
        "A member cannot reverse an on-chain payment, and neither can Payvify, so there are no chargebacks. A refund is a new payment that you send from your own wallet, to an address the member confirms, on the same network and asset. When you refund, remove access with the same code you use for expiry and record the refund next to the invoice.",
    },
  ],
  sources: [
    {
      label: "Telegram Bot API reference",
      url: "https://core.telegram.org/bots/api",
    },
    {
      label: "Telegram bot features: BotFather and bot tokens",
      url: "https://core.telegram.org/bots/features",
    },
    {
      label: "Discord developer documentation: Guild resource and member role endpoints",
      url: "https://docs.discord.com/developers/resources/guild",
    },
    {
      label: "Discord developer documentation: Permissions and role hierarchy",
      url: "https://docs.discord.com/developers/topics/permissions",
    },
    {
      label: "Node.js documentation: crypto module (createHmac, timingSafeEqual)",
      url: "https://nodejs.org/api/crypto.html",
    },
  ],
  related_links: [
    { label: "REST API and webhook documentation", href: "/docs" },
    {
      label: "Verify HMAC-SHA256 webhooks",
      href: "/guides/hmac-sha256-webhook-verification-security-guide",
    },
    {
      label: "Recurring billing with renewal invoices",
      href: "/guides/saas-recurring-crypto-billing-renewal-invoices",
    },
    {
      label: "Refund policy for digital goods",
      href: "/guides/chargeback-free-digital-goods-refund-policy",
    },
    { label: "Crypto payments for digital products", href: "/solutions/digital-products" },
    { label: "Payvify for creators and educators", href: "/solutions/creators" },
  ],
  author_name: "Payvify Protocol Engineering",
  author_role: "Protocol and integrations team",
  reviewer_name: "Payvify Security Engineering",
  reviewer_role: "Security engineering team",
};

export default guide;
