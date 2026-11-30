import type { IntegrationPageEntry } from "../types";

const SERVICE_SAMPLE = `# app/services/payvify.rb: the Payvify calls your app needs. Standard library only.
require "erb"
require "json"
require "net/http"
require "openssl"
require "time"

module Payvify
  URL = "https://payvify.io"
  MAX_AGE = 15 * 60

  class Error < StandardError; end

  module_function

  # Creates an invoice for one order. Returns invoice_id, payment_url, expires_at, ...
  def create_invoice(order, site_url)
    uri = URI("#{URL}/api/v1/invoices")
    request = Net::HTTP::Post.new(uri, "Content-Type" => "application/json",
                                       "X-Payvify-Key" => ENV.fetch("PAYVIFY_API_KEY"))
    request.body = {
      amount: order.total.to_f.round(2), # a JSON number
      amount_currency: order.currency,   # "USD" or "EUR"
      order_id: order.id.to_s,
      description: "Order ##{order.id}",
      callback_url: "#{site_url}/payvify/webhook",
      success_url: "#{site_url}/orders/#{order.id}"
    }.to_json
    response = http(uri) { |h| h.request(request) }
    data = parse(response.body)
    raise Error, "Payvify #{response.code}: #{data['error'] || 'no details'}" unless %w[200 201].include?(response.code)
    data
  end

  # Reads an invoice; no key needed.
  def fetch_invoice(invoice_id)
    uri = URI("#{URL}/api/v1/invoices/#{ERB::Util.url_encode(invoice_id)}")
    response = http(uri) { |h| h.request(Net::HTTP::Get.new(uri)) }
    raise Error, "Payvify #{response.code}" unless response.code == "200"
    parse(response.body)
  end

  # The header must equal "sha256=" + HMAC-SHA256(raw body), keyed with the full whsec_ secret.
  def valid_signature?(raw_body, header)
    secret = ENV.fetch("PAYVIFY_WEBHOOK_SECRET", "")
    # Never verify without the real secret: an HMAC keyed with "" can be forged by anyone.
    unless secret.start_with?("whsec_")
      Rails.logger.error("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_")
      return false
    end

    expected = "sha256=" + OpenSSL::HMAC.hexdigest("SHA256", secret, raw_body)
    ActiveSupport::SecurityUtils.secure_compare(expected, header.to_s)
  end

  # Refuses deliveries signed more than 15 minutes ago (or dated in the future).
  def fresh?(timestamp)
    (Time.now - Time.iso8601(timestamp.to_s)).abs <= MAX_AGE
  rescue ArgumentError
    false
  end

  # requested_amount is in amount_currency; base_amount is always US dollars.
  def amount_matches?(invoice, order)
    currency = invoice["amount_currency"] || "USD"
    amount = invoice["requested_amount"] || (currency == "USD" ? invoice["base_amount"] : nil)
    currency == order.currency && !amount.nil? && (amount.to_f - order.total.to_f).abs <= 0.01
  end

  # Marks the order paid once, after the amount check. Webhooks and polls can repeat.
  def settle(order, invoice)
    return if order.status == "paid"

    unless amount_matches?(invoice, order)
      Rails.logger.warn("Payvify amount differs from order #{order.id}: #{invoice['invoice_id']}")
      return
    end
    # Only an order still awaiting payment changes, so two deliveries cannot fulfil it twice.
    updated = Order.where(id: order.id, status: "awaiting_payment")
                   .update_all(status: "paid", payvify_tx_hash: invoice["tx_hash"], paid_at: Time.current)
    # Enqueue your confirmation and fulfilment jobs here when updated == 1.
    updated
  end

  def parse(body)
    JSON.parse(body.to_s)
  rescue JSON::ParserError
    {}
  end

  def http(uri, &block)
    Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https",
                                        open_timeout: 10, read_timeout: 20, &block)
  end
end`;

const WEBHOOK_SAMPLE = `# app/controllers/payvify_webhooks_controller.rb
class PayvifyWebhooksController < ApplicationController
  # Payvify cannot send a CSRF token; the HMAC signature protects this action.
  skip_forgery_protection
  # If ApplicationController requires sign-in, skip that here too, for example:
  # skip_before_action :authenticate_user!

  def create
    raw = request.raw_post # the exact bytes Payvify signed
    return head(:unauthorized) unless Payvify.valid_signature?(raw, request.headers["X-Payvify-Signature"])

    event = Payvify.parse(raw)
    return head(:bad_request) unless event.is_a?(Hash) && Payvify.fresh?(event["timestamp"])
    return head(:ok) if event["test"] == true      # Send test webhook in Dashboard > Developers
    return head(:ok) unless event["status"] == "paid" # pending, confirming or expired

    order = Order.find_by(id: event["order_id"])
    return head(:bad_request) unless order && order.payvify_invoice_id == event["invoice_id"]

    Payvify.settle(order, event)
    head :ok # within 8 seconds, no redirect
  end
end`;

const ORDERS_SAMPLE = `# app/controllers/orders_controller.rb (the pay action)
class OrdersController < ApplicationController
  def pay
    order = current_user.orders.find(params[:id])
    return head(:not_found) unless order.status == "awaiting_payment"

    # Reuse an invoice that is still open instead of creating a second one.
    if order.payvify_payment_url.present? && order.payvify_expires_at&.future?
      return redirect_to(order.payvify_payment_url, allow_other_host: true, status: :see_other)
    end

    invoice = Payvify.create_invoice(order, ENV.fetch("SITE_URL"))
    order.update!(payvify_invoice_id: invoice["invoice_id"],
                  payvify_payment_url: invoice["payment_url"],
                  payvify_expires_at: invoice["expires_at"])
    redirect_to invoice["payment_url"], allow_other_host: true, status: :see_other
  rescue Payvify::Error, Net::OpenTimeout, Net::ReadTimeout => e
    Rails.logger.error("Payvify invoice failed: #{e.message}")
    redirect_to order_path(params[:id]), alert: "We could not start the crypto payment. Please try again."
  end
end

# config/routes.rb
#   post "/payvify/webhook", to: "payvify_webhooks#create"
#   resources :orders, only: :show do
#     post :pay, on: :member
#   end`;

const JOB_SAMPLE = `# app/jobs/payvify_poll_job.rb: the fallback when a webhook is blocked.
class PayvifyPollJob < ApplicationJob
  queue_as :default

  def perform
    Order.where(status: "awaiting_payment").where.not(payvify_invoice_id: nil)
         .where("created_at > ?", 48.hours.ago).order(created_at: :desc).limit(20).each do |order|
      invoice = Payvify.fetch_invoice(order.payvify_invoice_id)
      next unless invoice["invoice_id"] == order.payvify_invoice_id && invoice["status"] == "paid"

      Payvify.settle(order, invoice)
    rescue Payvify::Error, Net::OpenTimeout, Net::ReadTimeout => e
      Rails.logger.warn("Payvify poll #{order.id}: #{e.message}")
    end
  end
end

# config/recurring.yml (Solid Queue, Rails 8):
#   production:
#     payvify_poll:
#       class: PayvifyPollJob
#       schedule: every minute`;

const entry: IntegrationPageEntry = {
  slug: "ruby-on-rails",
  name: "Ruby on Rails",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in Ruby on Rails",
  metaDescription:
    "Rails integration with Net::HTTP: create Payvify invoices, verify signed webhooks with secure_compare and poll open orders from a recurring job.",
  heroTitle: "Accept crypto payments in Ruby on Rails",
  heroSubtitle:
    "A small Payvify module on Ruby's standard library, a webhook controller with skip_forgery_protection, a pay action and a recurring job as a fallback.",
  summary:
    "The Payvify module creates an invoice for the order with your store's API key, and the pay action redirects the customer to its payment page. The webhook controller reads `request.raw_post`, checks the signature with OpenSSL::HMAC.hexdigest and ActiveSupport::SecurityUtils.secure_compare, the timestamp, the invoice id and the amount, and marks the order paid once. A recurring job reads the status of open orders in case a webhook is blocked.",
  bestFor: [
    "Rails 7 and 8 applications",
    "Custom shops, marketplaces and SaaS billing on Rails",
    "Teams already running Active Job with Solid Queue or Sidekiq",
  ],
  requirements: [
    "Rails 7 or newer (Ruby 3.1 or newer)",
    "A public HTTPS address for the webhook",
    "Active Job with a recurring schedule (Solid Queue, sidekiq-cron or cron)",
    "An orders table with status, total, currency and payvify_invoice_id, payvify_payment_url, payvify_expires_at and payvify_tx_hash columns",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Put the keys in the environment",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and set `PAYVIFY_API_KEY`, `PAYVIFY_WEBHOOK_SECRET` and `SITE_URL` in the environment of the web and job processes. Rails credentials work too: read them with `Rails.application.credentials` instead of `ENV`.",
      check:
        "This request answers 400 with `Validation failed`, which proves the key works without creating an invoice: `curl -s -X POST https://payvify.io/api/v1/invoices -H \"Content-Type: application/json\" -H \"X-Payvify-Key: $PAYVIFY_API_KEY\" -d '{}'`.",
    },
    {
      title: "Add the Payvify module",
      body:
        "Save the first sample as `app/services/payvify.rb`. It creates invoices, reads invoices, checks signatures, timestamps and amounts, and settles orders with a conditional `update_all`, so a repeated delivery cannot fulfil an order twice.",
      check:
        "In `bin/rails console`, `Payvify.create_invoice(order, ENV[\"SITE_URL\"])` for a $1 test order returns a hash whose `invoice_id` starts with `inv_`.",
    },
    {
      title: "Create the invoice in the pay action",
      body:
        "Add the pay action and the routes (third sample). It reuses an open invoice or creates one, saves it on the order and redirects with `allow_other_host: true`, which Rails 7 requires for a redirect to another site.",
      check: "Submitting the Pay with crypto button on a test order opens the Payvify payment page showing the order total.",
    },
    {
      title: "Add the webhook controller",
      body:
        "Save the second sample. `skip_forgery_protection` lets Payvify post without a CSRF token; the signature check protects the action instead. The action reads `request.raw_post`, because the signature covers the exact bytes, and answers 200.\n\nIf `ApplicationController` requires sign-in, skip that callback here too.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify/webhook` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200, and `curl -i -X POST https://your-site/payvify/webhook` gets 401.",
    },
    {
      title: "Schedule the fallback job",
      body:
        "Save the fourth sample and run it every minute: `config/recurring.yml` with Solid Queue on Rails 8, sidekiq-cron, or a cron line calling `bin/rails runner 'PayvifyPollJob.perform_now'`. It reads up to 20 orders awaiting payment from the last 48 hours and asks Payvify for their status, which needs no key.",
      check: "With the webhook route removed, a paid test order still turns paid within about a minute.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "payvify.io has no test network. Create a $1 order on your live site and pay it with USDC on Base or Solana from your own wallet; the money lands in your own payout wallet. Open Dashboard > Webhooks to see the delivery and your response.",
      check: "The order turns paid, and Dashboard > Webhooks shows the delivery answered with HTTP 200.",
    },
  ],
  codeSamples: [
    { label: "app/services/payvify.rb: invoices, signatures, amounts and settlement", language: "ruby", code: SERVICE_SAMPLE },
    { label: "app/controllers/payvify_webhooks_controller.rb", language: "ruby", code: WEBHOOK_SAMPLE },
    { label: "The pay action and the routes", language: "ruby", code: ORDERS_SAMPLE },
    { label: "app/jobs/payvify_poll_job.rb: the recurring fallback", language: "ruby", code: JOB_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, add both, for example `network: \"bitcoin\", currency: \"BTC\"`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "Webhooks fail with ActionController::InvalidAuthenticityToken",
      cause: "The controller still checks the CSRF token.",
      fix: "Keep skip_forgery_protection in PayvifyWebhooksController, as in the sample.",
    },
    {
      symptom: "Webhooks get a 302 to the sign-in page",
      cause: "A before_action such as authenticate_user! runs for the webhook controller.",
      fix: "Skip it in PayvifyWebhooksController. Payvify counts a redirect as a failed delivery.",
    },
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was taken from params, which Rails has already parsed, or the secret is incomplete.",
      fix: "Hash request.raw_post, and use the full secret including `whsec_`.",
    },
    {
      symptom: "The redirect to the payment page raises UnsafeRedirectError",
      cause: "Rails 7 blocks redirects to other hosts by default.",
      fix: "Pass allow_other_host: true, as the sample does.",
    },
    {
      symptom: "POST /api/v1/invoices answers 400 with Validation failed",
      cause: "amount was sent as a string (a BigDecimal serialises to text in JSON), or order_id as a number.",
      fix: "Send order.total.to_f.round(2) and order.id.to_s; the `issues` object in the response names each field.",
    },
    {
      symptom: "503 with code CHECKOUT_PAUSED, CHAIN_PAUSED, COIN_PAUSED or PRICE_UNAVAILABLE",
      cause: "Payments are paused for the platform, a network or a coin, or a price is temporarily unavailable.",
      fix: "Show the customer a retry message, or leave network and currency out so the customer can pick another coin.",
    },
  ],
  faqs: [
    {
      question: "Why not use params in the webhook?",
      answer:
        "The signature covers the exact bytes Payvify sent. params is Rails' parsed copy, so hashing it would not match. Hash request.raw_post, then parse it.",
    },
    {
      question: "Can I use Faraday or HTTParty?",
      answer:
        "Yes. The calls are a JSON POST with one header and a GET, so any HTTP client works; keep the timeouts short.",
    },
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise the webhook without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect, and keep the recurring job for deliveries that never arrive.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Set the order currency to EUR. The webhook then carries amount_currency and requested_amount in euros and base_amount in dollars, which amount_matches? already handles.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Python", href: "/integrations/python" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Invoice lifecycle and idempotent checkout", href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout" },
    { label: "Security", href: "/security" },
  ],
  limitations: [
    "Invoices are stated in USD or EUR; convert other currencies before creating them.",
    "Refunds are not an API call: send them from your own wallet.",
    "There is no test network; tests use real payments of a dollar or more.",
    "The webhook must be reachable over public HTTPS without signing in.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
