import type { IntegrationPageEntry } from "../types";

const HELPERS_SAMPLE = `"""payvify.py: the Payvify calls your server needs. Python 3.9+, pip install requests."""
import hashlib
import hmac
import json
import logging
import os
from datetime import datetime, timezone
from urllib.parse import quote

import requests

import orders  # your database code: find_order, mark_paid, flag_for_review, awaiting_payment

PAYVIFY_URL = "https://payvify.io"
MAX_AGE_SECONDS = 15 * 60
log = logging.getLogger("payvify")


def create_invoice(order, site_url):
    """Creates an invoice for one order. Returns invoice_id, payment_url, expires_at, ..."""
    response = requests.post(
        f"{PAYVIFY_URL}/api/v1/invoices",
        headers={"X-Payvify-Key": os.environ["PAYVIFY_API_KEY"]},
        json={
            "amount": round(float(order["total"]), 2),  # a JSON number
            "amount_currency": order["currency"],  # "USD" or "EUR"
            "order_id": str(order["id"]),
            "description": f"Order #{order['id']}",
            "callback_url": f"{site_url}/payvify/webhook",
            "success_url": f"{site_url}/orders/{quote(str(order['id']))}",
        },
        timeout=20,
    )
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code not in (200, 201):
        raise RuntimeError(f"Payvify {response.status_code}: {data.get('error', 'no details')}")
    return data


def fetch_invoice(invoice_id):
    """Reads an invoice; no key needed."""
    response = requests.get(f"{PAYVIFY_URL}/api/v1/invoices/{quote(invoice_id, safe='')}", timeout=20)
    response.raise_for_status()
    return response.json()


def signature_is_valid(raw_body, header):
    """The header must equal "sha256=" + HMAC-SHA256(raw body), keyed with the full whsec_ secret."""
    secret = os.environ.get("PAYVIFY_WEBHOOK_SECRET", "")
    if not secret.startswith("whsec_"):
        # Never verify without the real secret: an HMAC keyed with "" can be forged by anyone.
        log.error("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_")
        return False
    expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    # Bytes on both sides: compare_digest raises TypeError on a str with non-ASCII characters.
    return hmac.compare_digest(expected.encode(), (header or "").encode())


def _parse_time(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else None


def is_fresh(timestamp):
    """Refuses deliveries signed more than 15 minutes ago (or dated in the future)."""
    sent_at = _parse_time(timestamp)
    return sent_at is not None and abs((datetime.now(timezone.utc) - sent_at).total_seconds()) <= MAX_AGE_SECONDS


def still_open(expires_at):
    expiry = _parse_time(expires_at)
    return expiry is not None and expiry > datetime.now(timezone.utc)


def amount_matches(invoice, order):
    """requested_amount is in amount_currency; base_amount is always US dollars."""
    currency = invoice.get("amount_currency") or "USD"
    amount = invoice.get("requested_amount")
    if amount is None and currency == "USD":
        amount = invoice.get("base_amount")
    return (
        currency == order["currency"]
        and amount is not None
        and abs(float(amount) - float(order["total"])) <= 0.01
    )


def settle(order, invoice):
    """Marks the order paid once, after the amount check. Webhooks and polls can repeat."""
    if order["status"] == "paid":
        return
    if not amount_matches(invoice, order):
        orders.flag_for_review(order["id"], f"Payvify amount differs from the order total: {invoice.get('invoice_id')}")
        return
    # mark_paid must only change an order still awaiting payment, for example
    # UPDATE orders SET status = 'paid', tx_hash = %s WHERE id = %s AND status = 'awaiting_payment'
    orders.mark_paid(order["id"], invoice.get("tx_hash"))


def process_webhook(raw_body, signature_header):
    """Checks one delivery and settles the order. Returns (HTTP status, text)."""
    if not signature_is_valid(raw_body, signature_header):
        return 401, "bad signature"
    try:
        event = json.loads(raw_body)
    except ValueError:
        return 400, "bad json"
    if not isinstance(event, dict) or not is_fresh(event.get("timestamp")):
        return 400, "stale"
    if event.get("test") is True:
        return 200, "test received"  # Send test webhook in Dashboard > Developers
    if event.get("status") != "paid":
        return 200, "ignored"  # pending, confirming or expired
    order = orders.find_order(str(event.get("order_id")))
    if order is None or order["payvify_invoice_id"] != event.get("invoice_id"):
        return 400, "unknown invoice"
    settle(order, event)
    return 200, "ok"


def poll_open_orders():
    """The fallback when a webhook is blocked: run it every minute."""
    for order in orders.awaiting_payment(hours=48, limit=20):
        try:
            invoice = fetch_invoice(order["payvify_invoice_id"])
        except requests.RequestException as error:
            log.warning("Payvify poll failed for order %s: %s", order["id"], error)
            continue
        if invoice.get("invoice_id") == order["payvify_invoice_id"] and invoice.get("status") == "paid":
            settle(order, invoice)`;

const FLASK_SAMPLE = `# app.py: Flask 2 or newer.
import os

import requests
from flask import Flask, abort, redirect, request

import orders
import payvify

app = Flask(__name__)
SITE_URL = os.environ["SITE_URL"]


@app.post("/payvify/webhook")
def payvify_webhook():
    # get_data() returns the raw bytes Payvify signed. If you use Flask-WTF,
    # exempt this view: csrf.exempt(payvify_webhook).
    status, text = payvify.process_webhook(request.get_data(), request.headers.get("X-Payvify-Signature"))
    return text, status, {"Content-Type": "text/plain"}


@app.post("/orders/<order_id>/pay")
def pay(order_id):
    # Check here that the order belongs to the signed-in customer.
    order = orders.find_order(order_id)
    if order is None or order["status"] != "awaiting_payment":
        abort(404)
    if order.get("payvify_payment_url") and payvify.still_open(order.get("payvify_expires_at")):
        return redirect(order["payvify_payment_url"], code=303)
    try:
        invoice = payvify.create_invoice(order, SITE_URL)
    except (RuntimeError, requests.RequestException) as error:
        app.logger.error("Payvify invoice failed: %s", error)
        return "We could not start the crypto payment. Please try again or choose another payment method.", 502
    orders.save_invoice(order["id"], invoice["invoice_id"], invoice["payment_url"], invoice["expires_at"])
    return redirect(invoice["payment_url"], code=303)`;

const DJANGO_SAMPLE = `# views.py: Django 3.2 or newer.
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

import payvify


@csrf_exempt  # Payvify cannot send a CSRF token; the HMAC signature protects this view
@require_POST
def payvify_webhook(request):
    status, text = payvify.process_webhook(request.body, request.headers.get("X-Payvify-Signature"))
    return HttpResponse(text, status=status, content_type="text/plain")


# urls.py
#   path("payvify/webhook", views.payvify_webhook),
#
# yourapp/management/commands/payvify_poll.py, run every minute from cron:
#   from django.core.management.base import BaseCommand
#   import payvify
#
#   class Command(BaseCommand):
#       help = "Ask Payvify about orders awaiting payment."
#
#       def handle(self, *args, **options):
#           payvify.poll_open_orders()`;

const FASTAPI_SAMPLE = `# main.py: FastAPI.
from fastapi import FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool

import payvify

app = FastAPI()


@app.post("/payvify/webhook")
async def payvify_webhook(request: Request):
    raw = await request.body()  # the raw bytes Payvify signed; do not declare a JSON body model
    status, text = await run_in_threadpool(
        payvify.process_webhook, raw, request.headers.get("x-payvify-signature")
    )
    return Response(content=text, status_code=status, media_type="text/plain")`;

const entry: IntegrationPageEntry = {
  slug: "python",
  name: "Python",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in Python",
  metaDescription:
    "Python integration for Flask, Django and FastAPI: create Payvify invoices, verify signed webhooks with hmac.compare_digest and poll status.",
  heroTitle: "Accept crypto payments in Python",
  heroSubtitle:
    "One framework-free module creates invoices, verifies signed webhooks and polls the status; short adapters connect it to Flask, Django or FastAPI.",
  summary:
    "payvify.py creates an invoice for the order with your store's API key, and your view redirects the customer to its payment page. When the invoice is paid, Payvify sends a signed webhook; the view passes the raw body to process_webhook, which checks the signature with hmac.compare_digest, the timestamp, the invoice id and the amount, and marks the order paid once. poll_open_orders reads the status of open orders in case a webhook is blocked.",
  bestFor: [
    "Flask, Django and FastAPI applications",
    "Custom shops, SaaS billing and internal order systems",
    "Teams that want one tested module shared by several services",
  ],
  requirements: [
    "Python 3.9 or newer and the requests package",
    "A public HTTPS address for the webhook",
    "Cron, Celery beat or another scheduler for the fallback",
    "A Payvify store with payout addresses, its API key and its webhook secret",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Put the keys in the environment",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and set `PAYVIFY_API_KEY`, `PAYVIFY_WEBHOOK_SECRET` and `SITE_URL` in the environment of your app and of your scheduler.\n\nKeep them out of `settings.py` and out of Git.",
      check:
        "This request answers 400 with `Validation failed`, which proves the key works without creating an invoice: `curl -s -X POST https://payvify.io/api/v1/invoices -H \"Content-Type: application/json\" -H \"X-Payvify-Key: $PAYVIFY_API_KEY\" -d '{}'`.",
    },
    {
      title: "Add payvify.py",
      body:
        "Save the first sample as `payvify.py` and write an `orders` module with `find_order`, `save_invoice`, `mark_paid`, `flag_for_review` and `awaiting_payment` for your database. `mark_paid` must only update an order still awaiting payment, so a repeated delivery cannot fulfil it twice.\n\n- `amount` must be a JSON number and `order_id` a string.\n- Leave `network` and `currency` out and the customer chooses the coin on the payment page.",
      check:
        "`payvify.create_invoice({\"id\": \"test-1\", \"total\": 1, \"currency\": \"USD\"}, site_url)` returns a dict whose `invoice_id` starts with `inv_` and whose `payment_url` starts with `https://payvify.io/pay/`.",
    },
    {
      title: "Create the invoice when the customer pays",
      body:
        "Call `create_invoice` from the view behind Pay with crypto, store `invoice_id`, `payment_url` and `expires_at` on the order and redirect with 303. The Flask sample shows the whole view, including reuse of an invoice that is still open.",
      check: "Submitting the Pay with crypto form on a test order opens the Payvify payment page showing the order total.",
    },
    {
      title: "Add the webhook view for your framework",
      body:
        "Pass the raw request body to `process_webhook`: `request.get_data()` in Flask, `request.body` in Django, `await request.body()` in FastAPI. Never parse the JSON first: the signature covers the exact bytes.\n\n- Django: keep `@csrf_exempt` on the view.\n- Flask-WTF: exempt the view from CSRF.\n- FastAPI: do not declare a body model on the route.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify/webhook` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200, and `curl -i -X POST https://your-site/payvify/webhook` gets 401.",
    },
    {
      title: "Schedule the fallback",
      body:
        "Run `poll_open_orders()` every minute: a cron job calling a Django management command or a small script, or a Celery beat task. It reads up to 20 orders awaiting payment from the last 48 hours and asks `GET /api/v1/invoices/{id}`, which needs no key.",
      check: "With the webhook view disabled, a paid test order still turns paid within about a minute.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "payvify.io has no test network. Create a $1 order on your live site and pay it with USDC on Base or Solana from your own wallet; the money lands in your own payout wallet. Open Dashboard > Webhooks to see the delivery and your response.",
      check: "The order turns paid, and Dashboard > Webhooks shows the delivery answered with HTTP 200.",
    },
  ],
  codeSamples: [
    { label: "payvify.py: invoices, signatures, amounts, settlement and polling", language: "python", code: HELPERS_SAMPLE },
    { label: "Flask: the webhook and the pay view", language: "python", code: FLASK_SAMPLE },
    { label: "Django: the webhook view and the poll command", language: "python", code: DJANGO_SAMPLE },
    { label: "FastAPI: the webhook route", language: "python", code: FASTAPI_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, add both, for example `\"network\": \"solana\", \"currency\": \"USDT\"`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "Django answers 403 to every webhook",
      cause: "The CSRF middleware rejects the POST.",
      fix: "Decorate the view with @csrf_exempt, as in the sample; the HMAC signature protects it.",
    },
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was parsed and re-serialised before hashing (request.json, request.POST or a FastAPI body model), or the secret is incomplete.",
      fix: "Hash the raw bytes exactly as received, and use the full secret including `whsec_`.",
    },
    {
      symptom: "compare_digest raises TypeError",
      cause: "It was given a str with non-ASCII characters, or a str and bytes.",
      fix: "Compare bytes with bytes, as signature_is_valid does.",
    },
    {
      symptom: "POST /api/v1/invoices answers 400 with Validation failed",
      cause: "amount was sent as a string (for example a Decimal turned into text), or order_id as a number.",
      fix: "Send round(float(total), 2) and str(order_id); the `issues` object in the response names each field.",
    },
    {
      symptom: "Webhooks never arrive",
      cause: "The callback URL is not public HTTPS, a firewall blocks it, or it redirects (Django's APPEND_SLASH can add a slash).",
      fix: "Use the exact final URL, without a redirect, and keep the poll running.",
    },
    {
      symptom: "503 with code CHECKOUT_PAUSED, CHAIN_PAUSED, COIN_PAUSED or PRICE_UNAVAILABLE",
      cause: "Payments are paused for the platform, a network or a coin, or a price is temporarily unavailable.",
      fix: "Show the customer a retry message, or leave network and currency out so the customer can pick another coin.",
    },
  ],
  faqs: [
    {
      question: "Why does process_webhook take the raw bytes?",
      answer:
        "The signature is computed over the exact bytes Payvify sent. Parsing the JSON and serialising it again can change spacing or key order, and the signature would no longer match.",
    },
    {
      question: "Can I use httpx instead of requests?",
      answer:
        "Yes. The calls are a JSON POST with one header and a GET, so any HTTP client works; keep the 20-second timeout.",
    },
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise the webhook without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect, and keep the poll for deliveries that never arrive.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Set the order currency to EUR. The webhook then carries amount_currency and requested_amount in euros and base_amount in dollars, which amount_matches already handles.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Go (Golang)", href: "/integrations/go" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Invoice lifecycle and idempotent checkout", href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout" },
    { label: "Solutions for SaaS", href: "/solutions/saas" },
  ],
  limitations: [
    "Invoices are stated in USD or EUR; convert other currencies before creating them.",
    "Refunds are not an API call: send them from your own wallet.",
    "There is no test network; tests use real payments of a dollar or more.",
    "The webhook must be reachable over public HTTPS.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
