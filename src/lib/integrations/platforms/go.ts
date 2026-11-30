import type { IntegrationPageEntry } from "../types";

const CLIENT_SAMPLE = `// payvify.go: the Payvify calls your server needs. Go 1.22 or newer, standard library only.
package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const payvifyURL = "https://payvify.io"

var payvifyClient = &http.Client{Timeout: 20 * time.Second}

// Invoice holds the fields of a Payvify response or webhook that this code reads.
type Invoice struct {
	Test            bool     \`json:"test"\`
	InvoiceID       string   \`json:"invoice_id"\`
	OrderID         string   \`json:"order_id"\`
	Status          string   \`json:"status"\` // pending, confirming, paid or expired
	PaymentURL      string   \`json:"payment_url"\`
	ExpiresAt       string   \`json:"expires_at"\`
	BaseAmount      float64  \`json:"base_amount"\` // always US dollars
	AmountCurrency  string   \`json:"amount_currency"\`
	RequestedAmount *float64 \`json:"requested_amount"\` // in AmountCurrency
	TxHash          string   \`json:"tx_hash"\`
	Timestamp       string   \`json:"timestamp"\`
}

// Order is your own order record.
type Order struct {
	ID               string
	Total            float64
	Currency         string // "USD" or "EUR"
	Status           string // "awaiting_payment", "paid", ...
	PayvifyInvoiceID string
	PaymentURL       string
	ExpiresAt        time.Time
}

// CreateInvoice asks Payvify for an invoice for one order.
func CreateInvoice(ctx context.Context, order Order, siteURL string) (Invoice, error) {
	body, err := json.Marshal(map[string]any{
		"amount":          math.Round(order.Total*100) / 100, // a JSON number
		"amount_currency": order.Currency,
		"order_id":        order.ID,
		"description":     "Order #" + order.ID,
		"callback_url":    siteURL + "/payvify/webhook",
		"success_url":     siteURL + "/orders/" + url.PathEscape(order.ID),
	})
	if err != nil {
		return Invoice{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, payvifyURL+"/api/v1/invoices", bytes.NewReader(body))
	if err != nil {
		return Invoice{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Payvify-Key", os.Getenv("PAYVIFY_API_KEY"))
	resp, err := payvifyClient.Do(req)
	if err != nil {
		return Invoice{}, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Invoice{}, err
	}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		var problem struct {
			Error string \`json:"error"\`
		}
		_ = json.Unmarshal(raw, &problem)
		return Invoice{}, fmt.Errorf("payvify %d: %s", resp.StatusCode, problem.Error)
	}
	var invoice Invoice
	err = json.Unmarshal(raw, &invoice)
	return invoice, err
}

// FetchInvoice reads an invoice; no key needed.
func FetchInvoice(ctx context.Context, invoiceID string) (Invoice, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, payvifyURL+"/api/v1/invoices/"+url.PathEscape(invoiceID), nil)
	if err != nil {
		return Invoice{}, err
	}
	resp, err := payvifyClient.Do(req)
	if err != nil {
		return Invoice{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Invoice{}, fmt.Errorf("payvify %d", resp.StatusCode)
	}
	var invoice Invoice
	err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&invoice)
	return invoice, err
}

// ValidSignature reports whether header is "sha256=" + HMAC-SHA256(body),
// keyed with the full whsec_ secret.
func ValidSignature(body []byte, header string) bool {
	secret := os.Getenv("PAYVIFY_WEBHOOK_SECRET")
	// Never verify without the real secret: an HMAC keyed with "" can be forged by anyone.
	if !strings.HasPrefix(secret, "whsec_") {
		log.Print("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_")
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(header))
}

// Fresh refuses deliveries signed more than 15 minutes ago or dated in the future.
func Fresh(timestamp string) bool {
	sentAt, err := time.Parse(time.RFC3339Nano, timestamp)
	if err != nil {
		return false
	}
	age := time.Since(sentAt)
	return age <= 15*time.Minute && age >= -15*time.Minute
}

// AmountMatches checks the invoice was for the order total, in the order currency.
func AmountMatches(invoice Invoice, order Order) bool {
	currency := invoice.AmountCurrency
	if currency == "" {
		currency = "USD"
	}
	var amount float64
	switch {
	case invoice.RequestedAmount != nil:
		amount = *invoice.RequestedAmount
	case currency == "USD":
		amount = invoice.BaseAmount
	default:
		return false
	}
	return currency == order.Currency && math.Abs(amount-order.Total) <= 0.01
}`;

const SERVER_SAMPLE = `// main.go: checkout, webhook and polling with net/http.
package main

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"time"
)

// OrderStore is your database code.
type OrderStore interface {
	FindOrder(ctx context.Context, id string) (Order, error)
	SaveInvoice(ctx context.Context, orderID string, invoice Invoice) error
	// MarkPaid must only change an order still awaiting payment, for example
	// UPDATE orders SET status = 'paid', tx_hash = $2 WHERE id = $1 AND status = 'awaiting_payment'
	MarkPaid(ctx context.Context, orderID, txHash string) error
	FlagForReview(ctx context.Context, orderID, note string) error
	AwaitingPayment(ctx context.Context, since time.Time, limit int) ([]Order, error)
}

var store OrderStore // set to your implementation in main

func webhookHandler(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20)) // the exact bytes Payvify signed
	if err != nil {
		http.Error(w, "body too large", http.StatusBadRequest)
		return
	}
	if !ValidSignature(body, r.Header.Get("X-Payvify-Signature")) {
		http.Error(w, "bad signature", http.StatusUnauthorized)
		return
	}
	var event Invoice
	if err := json.Unmarshal(body, &event); err != nil || !Fresh(event.Timestamp) {
		http.Error(w, "malformed or stale", http.StatusBadRequest)
		return
	}
	if event.Test || event.Status != "paid" {
		w.WriteHeader(http.StatusOK) // Send test webhook, or pending, confirming, expired
		return
	}
	order, err := store.FindOrder(r.Context(), event.OrderID)
	if err != nil || order.PayvifyInvoiceID != event.InvoiceID {
		http.Error(w, "unknown invoice", http.StatusBadRequest)
		return
	}
	if err := settle(r.Context(), order, event); err != nil {
		log.Printf("payvify settle %s: %v", order.ID, err)
		http.Error(w, "try again", http.StatusInternalServerError) // Payvify retries the delivery
		return
	}
	w.WriteHeader(http.StatusOK) // within 8 seconds, no redirect
}

// payHandler runs when the customer chooses "Pay with crypto".
// Check that the order belongs to the signed-in customer before this runs.
func payHandler(w http.ResponseWriter, r *http.Request) {
	order, err := store.FindOrder(r.Context(), r.PathValue("id"))
	if err != nil || order.Status != "awaiting_payment" {
		http.NotFound(w, r)
		return
	}
	if order.PaymentURL != "" && time.Now().Before(order.ExpiresAt) {
		http.Redirect(w, r, order.PaymentURL, http.StatusSeeOther) // reuse the open invoice
		return
	}
	invoice, err := CreateInvoice(r.Context(), order, os.Getenv("SITE_URL"))
	if err == nil {
		err = store.SaveInvoice(r.Context(), order.ID, invoice)
	}
	if err != nil {
		log.Printf("payvify invoice %s: %v", order.ID, err)
		http.Error(w, "We could not start the crypto payment. Please try again.", http.StatusBadGateway)
		return
	}
	http.Redirect(w, r, invoice.PaymentURL, http.StatusSeeOther)
}

// settle marks the order paid once, after the amount check. Webhooks and polls can repeat.
func settle(ctx context.Context, order Order, invoice Invoice) error {
	if order.Status == "paid" {
		return nil
	}
	if !AmountMatches(invoice, order) {
		return store.FlagForReview(ctx, order.ID, "Payvify amount differs from the order total: "+invoice.InvoiceID)
	}
	return store.MarkPaid(ctx, order.ID, invoice.TxHash)
}

// pollOpenOrders is the fallback when a webhook is blocked: every minute it
// reads up to 20 orders awaiting payment from the last 48 hours.
func pollOpenOrders(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		orders, err := store.AwaitingPayment(ctx, time.Now().Add(-48*time.Hour), 20)
		if err != nil {
			log.Printf("payvify poll: %v", err)
			continue
		}
		for _, order := range orders {
			invoice, err := FetchInvoice(ctx, order.PayvifyInvoiceID)
			if err != nil {
				log.Printf("payvify poll %s: %v", order.ID, err)
				continue
			}
			if invoice.InvoiceID == order.PayvifyInvoiceID && invoice.Status == "paid" {
				if err := settle(ctx, order, invoice); err != nil {
					log.Printf("payvify settle %s: %v", order.ID, err)
				}
			}
		}
	}
}

func main() {
	// store = NewPostgresOrderStore(db) // your implementation
	mux := http.NewServeMux()
	mux.HandleFunc("POST /orders/{id}/pay", payHandler)
	mux.HandleFunc("POST /payvify/webhook", webhookHandler)
	go pollOpenOrders(context.Background())
	log.Fatal(http.ListenAndServe(":8080", mux))
}`;

const entry: IntegrationPageEntry = {
  slug: "go",
  name: "Go (Golang)",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in Go",
  metaDescription:
    "Go integration with net/http and the standard library: create Payvify invoices, verify signed webhooks with hmac.Equal and poll open orders.",
  heroTitle: "Accept crypto payments in Go",
  heroSubtitle:
    "Standard library only: an HTTP client that creates invoices, a net/http handler that verifies the signed webhook with crypto/hmac, and a ticker that polls open orders.",
  summary:
    "CreateInvoice asks Payvify for an invoice with your store's API key, and the pay handler redirects the customer to its payment page. The webhook handler reads the body with io.ReadAll, checks the signature with hmac.Equal, the timestamp, the invoice id and the amount, and marks the order paid once. A goroutine reads the status of open orders every minute in case a webhook is blocked.",
  bestFor: [
    "Go services built on net/http, chi, Echo or Gin",
    "Custom checkouts and billing back ends",
    "Teams that avoid third-party dependencies",
  ],
  requirements: [
    "Go 1.22 or newer (for the method and path patterns in ServeMux)",
    "A public HTTPS address for the webhook",
    "A Payvify store with payout addresses, its API key and its webhook secret",
    "An orders table with the Payvify invoice id, payment URL, expiry and transaction hash",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Put the keys in the environment",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and set `PAYVIFY_API_KEY`, `PAYVIFY_WEBHOOK_SECRET` and `SITE_URL` in the service's environment, for example in its systemd unit or container settings.",
      check:
        "This request answers 400 with `Validation failed`, which proves the key works without creating an invoice: `curl -s -X POST https://payvify.io/api/v1/invoices -H \"Content-Type: application/json\" -H \"X-Payvify-Key: $PAYVIFY_API_KEY\" -d '{}'`.",
    },
    {
      title: "Add payvify.go",
      body:
        "Save the first sample as `payvify.go`. It defines the Invoice and Order types, creates and reads invoices, and checks signatures, timestamps and amounts.\n\n- `requested_amount` is a pointer, because it can be null.\n- Leave `network` and `currency` out and the customer chooses the coin on the payment page.",
      check: "`go vet ./...` reports nothing, and a call to CreateInvoice for a $1 order returns an InvoiceID that starts with `inv_`.",
    },
    {
      title: "Create the invoice in the pay handler",
      body:
        "The second sample's `payHandler` reuses an open invoice or creates one, saves it with your store and redirects with 303. Implement `OrderStore` for your database; `MarkPaid` must only change an order still awaiting payment.",
      check: "A POST to `/orders/<id>/pay` for a test order redirects to the Payvify payment page showing the order total.",
    },
    {
      title: "Verify the webhook",
      body:
        "`webhookHandler` reads the body once with `io.ReadAll`, because the signature covers the exact bytes, compares signatures with `hmac.Equal`, refuses timestamps older than 15 minutes, ignores statuses other than `paid`, checks the stored invoice id and the amount, and answers 200. If settling fails it answers 500, and Payvify tries the delivery again.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify/webhook` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200, and `curl -i -X POST https://your-site/payvify/webhook` gets 401.",
    },
    {
      title: "Run the poller",
      body:
        "`pollOpenOrders` runs in a goroutine started from `main`. Every minute it reads up to 20 orders awaiting payment from the last 48 hours and asks `GET /api/v1/invoices/{id}`, which needs no key. If you run several instances, start it in only one of them or take a database lock first.",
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
    { label: "payvify.go: types, invoices, signatures and amounts", language: "go", code: CLIENT_SAMPLE },
    { label: "main.go: checkout, webhook and polling with net/http", language: "go", code: SERVER_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, add both to the JSON, for example `\"network\": \"tron\", \"currency\": \"USDT\"`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was decoded with json.NewDecoder before hashing, a middleware consumed it, or the secret is incomplete.",
      fix: "Read it once with io.ReadAll, hash those bytes, then json.Unmarshal them. Use the full secret including `whsec_`.",
    },
    {
      symptom: "time.Parse fails on the timestamp",
      cause: "The layout does not accept fractional seconds or the Z suffix.",
      fix: "Use time.RFC3339Nano, as Fresh does.",
    },
    {
      symptom: "json: cannot unmarshal null into requested_amount",
      cause: "The field is declared as float64, but it can be null.",
      fix: "Declare it as *float64, as in the Invoice type.",
    },
    {
      symptom: "POST /api/v1/invoices answers 400 with Validation failed",
      cause: "amount was marshalled as a string, or order_id as a number.",
      fix: "Send amount as a float64 and order_id as a string; the `issues` object in the response names each field.",
    },
    {
      symptom: "Webhooks never arrive",
      cause: "The callback URL is not public HTTPS, a firewall blocks it, or a reverse proxy redirects it.",
      fix: "Use the exact final URL, without a redirect, and keep the poller running.",
    },
    {
      symptom: "503 with code CHECKOUT_PAUSED, CHAIN_PAUSED, COIN_PAUSED or PRICE_UNAVAILABLE",
      cause: "Payments are paused for the platform, a network or a coin, or a price is temporarily unavailable.",
      fix: "Show the customer a retry message, or leave network and currency out so the customer can pick another coin.",
    },
  ],
  faqs: [
    {
      question: "Why hmac.Equal instead of ==?",
      answer:
        "== can stop at the first different byte, which leaks timing information an attacker can measure. hmac.Equal takes the same time whatever the input.",
    },
    {
      question: "Does it work with chi, Echo or Gin?",
      answer:
        "Yes. The handlers are plain http.HandlerFunc values; register them with your router and make sure no middleware reads the body before webhookHandler does.",
    },
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise the handler without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect, and keep the poller for deliveries that never arrive.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Set the order currency to EUR. The webhook then carries amount_currency and requested_amount in euros and base_amount in dollars, which AmountMatches already handles.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Node.js and Express", href: "/integrations/nodejs" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Invoice lifecycle and idempotent checkout", href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout" },
    { label: "Security", href: "/security" },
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
