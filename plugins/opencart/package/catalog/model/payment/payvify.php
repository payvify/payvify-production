<?php
/**
 * Payvify for OpenCart 1.0.0: storefront model.
 *
 * Offers the payment method at checkout, creates and reuses Payvify invoices,
 * and applies invoice updates (webhook, return page and scheduled checks all
 * go through applyInvoiceState) to OpenCart orders exactly once.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT
 * @link      https://payvify.io/integrations/opencart
 */
namespace Opencart\Catalog\Model\Extension\Payvify\Payment;

use Opencart\System\Library\Extension\Payvify\Gateway;

if (!defined('DIR_OPENCART')) {
	exit;
}

if (!class_exists('\Opencart\System\Library\Extension\Payvify\Gateway')) {
	require_once(__DIR__ . '/../../../system/library/gateway.php');
}

class Payvify extends \Opencart\System\Engine\Model {
	/** Invoice states that can still turn into a payment. */
	private const PAYABLE = [Gateway::STATUS_PENDING, Gateway::STATUS_CONFIRMING, Gateway::STATUS_EXPIRED, Gateway::STATUS_REPLACED, Gateway::STATUS_UNVERIFIED];

	// ------------------------------------------------------------------
	// Checkout
	// ------------------------------------------------------------------

	/**
	 * The payment method for the checkout, in the OpenCart 4.0.2+ format.
	 *
	 * @param array<string, mixed> $address
	 *
	 * @return array<string, mixed>
	 */
	public function getMethods(array $address = []): array {
		$this->load->language('extension/payvify/payment/payvify');

		if (!$this->config->get('payment_payvify_status') || !$this->isConfigured()) {
			return [];
		}

		// Payvify takes one-off payments only.
		if ($this->cart->hasSubscription()) {
			return [];
		}

		if (!$this->inGeoZone($address)) {
			return [];
		}

		if (!$this->canChargeIn($this->sessionCurrency())) {
			return [];
		}

		$title = $this->title();

		return [
			'code'       => 'payvify',
			'name'       => $title,
			'option'     => [
				'payvify' => [
					'code' => Gateway::PAYMENT_CODE,
					'name' => $title
				]
			],
			'sort_order' => (int)$this->config->get('payment_payvify_sort_order')
		];
	}

	public function isConfigured(): bool {
		return Gateway::isValidApiKey($this->setting('api_key')) && Gateway::isValidWebhookSecret($this->setting('webhook_secret')) && $this->baseUrl() !== '';
	}

	/** Title shown at checkout. Stored HTML-escaped, as OpenCart stores every setting. */
	public function title(): string {
		$title = $this->setting('title');

		return $title !== '' ? $title : $this->language->get('text_title');
	}

	public function baseUrl(): string {
		$url = $this->setting('url');

		return Gateway::normalizeBaseUrl($url === '' ? Gateway::DEFAULT_URL : $url);
	}

	public function webhookSecret(): string {
		$secret = $this->setting('webhook_secret');

		return Gateway::isValidWebhookSecret($secret) ? $secret : '';
	}

	public function cronToken(): string {
		$token = $this->setting('cron_token');

		return Gateway::isValidToken($token) ? $token : '';
	}

	/** USD and EUR are sent as they are; other currencies need an OpenCart USD rate. */
	public function canChargeIn(string $currency): bool {
		if ($currency === 'USD' || $currency === 'EUR') {
			return true;
		}

		return $currency !== '' && $this->currency->has($currency) && (float)$this->currency->getValue($currency) > 0 && $this->usdPerDefault() > 0;
	}

	/**
	 * The amount and currency to ask Payvify for.
	 *
	 * @param array<string, mixed> $order_info
	 *
	 * @return array{amount: float, amount_currency: string, order_amount: float, order_currency: string, rate: float}|null
	 */
	public function getInvoiceAmount(array $order_info): ?array {
		$code = is_string($order_info['currency_code'] ?? null) ? $order_info['currency_code'] : '';

		return Gateway::invoiceAmount((float)($order_info['total'] ?? 0), $code, (float)($order_info['currency_value'] ?? 0), $this->decimals($code), $this->usdPerDefault());
	}

	/**
	 * Returns the payment URL for the order: the open invoice when there is one
	 * for the same amount with more than two minutes left (or confirming),
	 * otherwise a new invoice. On success the order leaves the "missing orders"
	 * state and takes the Payvify pending status. 'paid' => true when the check
	 * made before replacing an invoice found the order paid.
	 *
	 * @param array<string, mixed> $order_info
	 * @param array{amount: float, amount_currency: string, order_amount: float, order_currency: string, rate: float} $amount
	 *
	 * @return array{ok: bool, payment_url?: string, reused?: bool, paid?: bool}
	 */
	public function openInvoice(array $order_info, array $amount): array {
		$this->load->language('extension/payvify/payment/payvify');
		$this->load->model('checkout/order');

		$order_id = (int)$order_info['order_id'];
		$latest = $this->getLatestRow($order_id);

		if ($latest && (string)$latest['status'] === Gateway::STATUS_PENDING && !Gateway::isOpenInvoice($latest, time(), Gateway::REUSE_MARGIN)) {
			// Expired or about to expire here. Ask Payvify first: a payment sent at the last
			// moment may be confirming or paid, and the customer must never pay twice.
			$this->checkInvoice($latest, 'checkout');

			$latest = $this->getRow((int)$latest['payvify_order_id']) ?: $latest;
			$now_info = $this->model_checkout_order->getOrder($order_id);

			if ($now_info && $this->orderState((int)$now_info['order_status_id']) === 'paid') {
				return ['ok' => true, 'paid' => true];
			}
		}

		// Reused only with enough time left to pay; a confirming invoice always.
		if ($latest && Gateway::isOpenInvoice($latest, time(), Gateway::REUSE_MARGIN) && Gateway::isSafeRedirectUrl((string)$latest['payment_url'])) {
			$same = (string)$latest['amount_currency'] === $amount['amount_currency'] && Gateway::sameAmount((float)$latest['amount'], $amount['amount']);

			// A payment that is already confirming is never replaced.
			if ($same || (string)$latest['status'] === Gateway::STATUS_CONFIRMING) {
				$this->debug('Order ' . $order_id . ': reusing open invoice ' . $latest['invoice_id'] . '.');

				return ['ok' => true, 'payment_url' => (string)$latest['payment_url'], 'reused' => true];
			}

			// The order total changed since that invoice was made: it must not be paid any more.
			$this->transition((int)$latest['payvify_order_id'], Gateway::STATUS_REPLACED, [Gateway::STATUS_PENDING]);
			$this->debug('Order ' . $order_id . ': the total changed, invoice ' . $latest['invoice_id'] . ' is replaced.');
		}

		$created = $this->createInvoice($order_info, $amount, $latest ? (string)$latest['invoice_id'] : '');

		if (!$created['ok']) {
			return ['ok' => false];
		}

		$row = $created['row'];
		$status_id = (int)$order_info['order_status_id'];

		if ($created['stored']) {
			// Payvify handed back an invoice this order already has: nothing was created.
			if ($status_id === 0) {
				$this->model_checkout_order->addHistory($order_id, $this->pendingStatusId(), '', false);
			}

			return ['ok' => true, 'payment_url' => (string)$row['payment_url'], 'reused' => true];
		}

		$prefix = $created['created'] ? 'text_note_created' : 'text_note_reused';

		if ($amount['order_currency'] !== $amount['amount_currency']) {
			$comment = sprintf($this->language->get($prefix . '_converted'), $row['invoice_id'], Gateway::formatMoney($amount['amount']), $amount['amount_currency'], Gateway::formatMoney($amount['order_amount']), $amount['order_currency'], $amount['order_currency'], Gateway::formatRate($amount['rate']), $amount['amount_currency']);
		} else {
			$comment = sprintf($this->language->get($prefix), $row['invoice_id'], Gateway::formatMoney($amount['amount']), $amount['amount_currency']);
		}

		$this->model_checkout_order->addHistory($order_id, $status_id > 0 ? $status_id : $this->pendingStatusId(), $comment, false);

		return ['ok' => true, 'payment_url' => $row['payment_url'], 'reused' => !$created['created']];
	}

	/**
	 * POST /api/v1/invoices and stores the invoice. Payvify answers 201 with a new
	 * invoice, or 200 with the invoice it already holds open for exactly the same
	 * request (a repeated or concurrent confirm): both are accepted, and an invoice
	 * this order already has keeps its row.
	 *
	 * @param array<string, mixed> $order_info
	 * @param array{amount: float, amount_currency: string, order_amount: float, order_currency: string, rate: float} $amount
	 * @param string $replaces the order's latest invoice, which the new one replaces ('' for the first)
	 *
	 * @return array{ok: bool, row?: array<string, mixed>, created?: bool, stored?: bool}
	 */
	public function createInvoice(array $order_info, array $amount, string $replaces = ''): array {
		$order_id = (int)$order_info['order_id'];
		$base = $this->baseUrl();
		$rail = Gateway::isValidRail($this->setting('rail')) ? $this->setting('rail') : '';
		$store_url = $this->storeUrl($order_info);
		// The same order and replaced invoice give the same key, so a repeated confirm sends the
		// same request and Payvify hands back the open invoice instead of making a second one.
		$secret = $this->webhookSecret();
		$return_key = $secret !== '' ? Gateway::returnKey($order_id, $replaces, $secret) : Gateway::newToken();

		$callback_url = $store_url . 'index.php?route=extension/payvify/payment/payvify.callback';
		$success_url = $store_url . 'index.php?route=extension/payvify/payment/payvify.return&order_id=' . $order_id . '&key=' . $return_key;

		$body = Gateway::createRequestBody($amount, $order_id, is_string($order_info['store_name'] ?? null) ? $order_info['store_name'] : '', $callback_url, $success_url, $rail, [
			'platform_version' => $this->platformVersion(),
			'store_url'        => $store_url,
			'replaces_invoice' => $replaces
		]);

		$this->debug('Order ' . $order_id . ': creating an invoice for ' . Gateway::formatMoney($amount['amount']) . ' ' . $amount['amount_currency'] . ($rail !== '' ? ' in ' . $rail : ', customer chooses the coin') . ($replaces !== '' ? ', replacing ' . $replaces : '') . '.');

		$response = Gateway::http('POST', $base . '/api/v1/invoices', Gateway::requestHeaders($this->setting('api_key')), Gateway::encodeJson($body), Gateway::CREATE_TIMEOUT);

		if ($response['status'] !== 201 && $response['status'] !== 200) {
			$this->logError('Order ' . $order_id . ': Payvify did not create the invoice: ' . Gateway::apiErrorSummary($response['status'], $response['body'], $response['error']) . '.');

			return ['ok' => false];
		}

		$json = Gateway::decodeObject($response['body']);
		$created = Gateway::parseCreatedInvoice($json, time());

		if (!$created || !$json) {
			$this->logError('Order ' . $order_id . ': Payvify answered ' . $response['status'] . ' without a usable invoice id or payment URL.');

			return ['ok' => false];
		}

		$mismatch = Gateway::createdInvoiceMismatch($json, $body);

		if ($mismatch !== '') {
			$this->logError('Order ' . $order_id . ': Payvify answered with invoice ' . $created['invoice_id'] . ', but ' . $mismatch . '. It was not used. Each shop must use its own Payvify store and API key (Dashboard > Developers on payvify.io).');

			return ['ok' => false];
		}

		$known = $this->getRowByInvoiceId($created['invoice_id']);

		if ($known) {
			if ((int)$known['order_id'] !== $order_id) {
				$this->logError('Order ' . $order_id . ': Payvify answered with invoice ' . $created['invoice_id'] . ', which this store holds for order ' . (int)$known['order_id'] . '. It was not used.');

				return ['ok' => false];
			}

			// Payvify holds it open again for this order (its clock decides): pending, with its expiry.
			$this->transition((int)$known['payvify_order_id'], Gateway::STATUS_PENDING, [Gateway::STATUS_PENDING, Gateway::STATUS_EXPIRED], ['expires_at' => $created['expires_at']]);
			$this->debug('Order ' . $order_id . ': Payvify handed back invoice ' . $created['invoice_id'] . ', which this order already has.');

			return ['ok' => true, 'row' => $this->getRow((int)$known['payvify_order_id']) ?: $known, 'created' => false, 'stored' => true];
		}

		$parts = Gateway::railParts($rail);

		$row = [
			'order_id'        => $order_id,
			'store_id'        => (int)($order_info['store_id'] ?? 0),
			'invoice_id'      => $created['invoice_id'],
			'payment_url'     => $created['payment_url'],
			'return_key'      => $return_key,
			'amount'          => $amount['amount'],
			'amount_currency' => $amount['amount_currency'],
			'order_amount'    => $amount['order_amount'],
			'order_currency'  => $amount['order_currency'],
			'rate'            => $amount['rate'],
			'network'         => $parts['network'] ?? '',
			'currency'        => $parts['currency'] ?? '',
			'status'          => Gateway::STATUS_PENDING,
			'expires_at'      => $created['expires_at']
		];

		try {
			$row['payvify_order_id'] = $this->addRow($row);
		} catch (\Throwable $e) {
			// A concurrent confirm stored the same invoice a moment earlier (unique invoice id).
			$known = $this->getRowByInvoiceId($created['invoice_id']);

			if ($known && (int)$known['order_id'] === $order_id) {
				return ['ok' => true, 'row' => $known, 'created' => false, 'stored' => true];
			}

			throw $e;
		}

		$this->debug('Order ' . $order_id . ': invoice ' . $created['invoice_id'] . ($response['status'] === 201 ? ' created.' : ' was already open at Payvify and is now stored.'));

		return ['ok' => true, 'row' => $row, 'created' => $response['status'] === 201, 'stored' => false];
	}

	// ------------------------------------------------------------------
	// Invoice updates (webhook, return page, scheduled checks)
	// ------------------------------------------------------------------

	/**
	 * Applies an authenticated invoice update to the order. The caller has
	 * already checked the signature and timestamp (webhook) or fetched the
	 * invoice from the configured Payvify URL (GET), and that the invoice
	 * belongs to the order.
	 *
	 * @param array<string, mixed> $row     stored invoice
	 * @param array<string, mixed> $payload webhook body or GET answer
	 *
	 * @return string what happened, for logs and the webhook answer
	 */
	public function applyInvoiceState(array $row, array $payload, string $source): string {
		$status = is_string($payload['status'] ?? null) ? $payload['status'] : '';

		if ($status === Gateway::STATUS_PAID) {
			return $this->applyPaid($row, $payload, $source);
		}

		if ($status === Gateway::STATUS_EXPIRED) {
			return $this->applyExpired($row);
		}

		if ($status === Gateway::STATUS_CONFIRMING) {
			$this->transition((int)$row['payvify_order_id'], Gateway::STATUS_CONFIRMING, [Gateway::STATUS_PENDING]);

			return 'confirming';
		}

		if ($status === Gateway::STATUS_PENDING) {
			// Payvify's clock decides when an invoice expires (status answers carry expires_at).
			$expires = Gateway::parseTime($payload['expires_at'] ?? null);

			if ($expires > 0 && $expires !== (int)$row['expires_at']) {
				$this->transition((int)$row['payvify_order_id'], Gateway::STATUS_PENDING, [Gateway::STATUS_PENDING], ['expires_at' => $expires]);
			}

			return 'pending';
		}

		return 'ignored';
	}

	/**
	 * Checks one invoice with GET /api/v1/invoices/{id} and applies the answer.
	 *
	 * @param array<string, mixed> $row
	 */
	public function checkInvoice(array $row, string $source): string {
		$base = $this->baseUrl();
		$invoice_id = (string)$row['invoice_id'];

		// Only the configured Payvify URL over https (or a local test host) is trusted.
		if ($base === '' || !Gateway::isAuthoritativeBaseUrl($base) || !Gateway::isValidInvoiceId($invoice_id)) {
			return 'not_checked';
		}

		$this->touchChecked((int)$row['payvify_order_id']);

		$response = Gateway::http('GET', $base . '/api/v1/invoices/' . rawurlencode($invoice_id), Gateway::requestHeaders(), null, Gateway::POLL_TIMEOUT);

		if ($response['status'] !== 200) {
			$this->debug('Status check of ' . $invoice_id . ' failed: ' . Gateway::apiErrorSummary($response['status'], $response['body'], $response['error']) . '.');

			return 'http_' . $response['status'];
		}

		$json = Gateway::decodeObject($response['body']);

		if (!$json || ($json['invoice_id'] ?? null) !== $invoice_id) {
			$this->debug('Status check of ' . $invoice_id . ': the answer was not this invoice.');

			return 'bad_answer';
		}

		if (array_key_exists('order_id', $json) && Gateway::parseOrderId($json['order_id']) !== (int)$row['order_id']) {
			$this->logError('Invoice ' . $invoice_id . ' belongs to another order according to Payvify; it was not applied to order ' . (int)$row['order_id'] . '.');

			return 'order_mismatch';
		}

		$result = $this->applyInvoiceState($row, $json, $source);

		$this->debug('Status check of ' . $invoice_id . ' (' . $source . '): ' . $result . '.');

		return $result;
	}

	/**
	 * The scheduled check: invoices of orders still waiting for payment, made in
	 * the last 48 hours, the least recently checked first (at most 20 per run).
	 * With an order id, only that order's invoices.
	 *
	 * @return array<string, int>
	 */
	public function poll(int $order_id = 0): array {
		$rows = $order_id > 0 ? $this->getCheckableRows($order_id) : $this->getPollRows(Gateway::POLL_LIMIT);

		$summary = ['checked' => 0, 'paid' => 0, 'expired' => 0, 'review' => 0, 'failed' => 0];
		$deadline = microtime(true) + 25;

		foreach ($rows as $row) {
			if (microtime(true) > $deadline) {
				break;
			}

			$result = $this->checkInvoice($row, $order_id > 0 ? 'manual' : 'cron');

			$summary['checked']++;

			if ($result === 'paid') {
				$summary['paid']++;
			} elseif ($result === 'expired') {
				$summary['expired']++;
			} elseif (in_array($result, ['amount_review', 'closed_review', 'unverified', 'duplicate', 'order_missing'], true)) {
				$summary['review']++;
			} elseif (str_starts_with($result, 'http_') || in_array($result, ['bad_answer', 'order_mismatch', 'not_checked'], true)) {
				$summary['failed']++;
			}
		}

		if ($summary['checked'] > 0) {
			$this->debug('Scheduled check: ' . Gateway::encodeJson($summary));
		}

		return $summary;
	}

	/**
	 * @param array<string, mixed> $row
	 * @param array<string, mixed> $payload
	 */
	private function applyPaid(array $row, array $payload, string $source): string {
		$id = (int)$row['payvify_order_id'];
		$order_id = (int)$row['order_id'];
		$invoice_id = (string)$row['invoice_id'];
		$parts = Gateway::paymentParts($payload);

		$paid_fields = [
			'tx_hash'       => $parts['tx_hash'],
			'paid_network'  => Gateway::cleanNetwork($payload['network'] ?? null),
			'paid_currency' => $parts['coin'],
			'pay_amount'    => $parts['amount'],
			'paid_at'       => time()
		];

		$this->load->language('extension/payvify/payment/payvify');
		$this->load->model('checkout/order');

		$order_info = $this->model_checkout_order->getOrder($order_id);

		if (!$order_info) {
			if (!$this->transition($id, Gateway::STATUS_REVIEW, self::PAYABLE, $paid_fields)) {
				return 'already_processed';
			}

			$this->logError('Invoice ' . $invoice_id . ' was paid but order ' . $order_id . ' no longer exists in OpenCart. Transaction: ' . $parts['tx_hash'] . '.');

			return 'order_missing';
		}

		$code = is_string($order_info['currency_code'] ?? null) ? $order_info['currency_code'] : '';
		$expected = Gateway::expectedAmount($row, (float)($order_info['total'] ?? 0), (float)($order_info['currency_value'] ?? 0), $this->decimals($code));
		$check = $expected === null ? 'mismatch' : Gateway::checkAmount($payload, $expected, (string)$row['amount_currency']);
		$expected_text = $expected === null ? '?' : Gateway::formatMoney($expected) . ' ' . (string)$row['amount_currency'];
		$reported = Gateway::reportedAmount($payload, (string)$row['amount_currency']);
		$tx_text = $parts['tx_hash'] !== '' ? $parts['tx_hash'] : $this->language->get('text_not_reported');

		if ($check === 'unverifiable') {
			// Only a EUR invoice without the EUR amount in the update gets here. The row stays
			// payable, so a later signed webhook with the EUR amount can still complete it.
			if ($this->transition($id, Gateway::STATUS_UNVERIFIED, [Gateway::STATUS_PENDING, Gateway::STATUS_CONFIRMING, Gateway::STATUS_EXPIRED, Gateway::STATUS_REPLACED], $paid_fields)) {
				$this->note($order_info, sprintf($this->language->get('text_note_unverified'), $invoice_id, $expected_text, $tx_text));
			}

			return in_array((string)$row['status'], [Gateway::STATUS_PAID, Gateway::STATUS_REVIEW], true) ? 'already_processed' : 'unverified';
		}

		if ($check === 'mismatch') {
			if (!$this->transition($id, Gateway::STATUS_REVIEW, self::PAYABLE, $paid_fields)) {
				return 'already_processed';
			}

			$this->note($order_info, sprintf($this->language->get('text_note_amount'), $invoice_id, $reported !== '' ? $reported : '?', $expected_text, $tx_text));
			$this->logError('Order ' . $order_id . ': invoice ' . $invoice_id . ' was paid with ' . ($reported !== '' ? $reported : 'an unknown amount') . ' but the order is worth ' . $expected_text . '. The order was not changed.');

			return 'amount_review';
		}

		// Claim the payment: only one request (webhook, return page or check) gets past this.
		if (!$this->transition($id, Gateway::STATUS_PAID, self::PAYABLE, $paid_fields)) {
			return 'already_processed';
		}

		$state = $this->orderState((int)$order_info['order_status_id']);

		if ($state === 'awaiting') {
			$comment = sprintf($this->language->get('text_note_paid'), $parts['amount'], $parts['coin'], $parts['network'], $tx_text);

			try {
				$this->model_checkout_order->addHistory($order_id, $this->paidStatusId(), $comment, false);

				if ($parts['tx_hash'] !== '') {
					$this->model_checkout_order->editTransactionId($order_id, $parts['tx_hash']);
				}
			} catch (\Throwable $e) {
				// Give the claim back so the next webhook or check can try again.
				$this->setStatus($id, (string)$row['status']);

				throw $e;
			}

			$this->debug('Order ' . $order_id . ' marked paid from the ' . $source . ' (invoice ' . $invoice_id . ').');

			return 'paid';
		}

		if ($state === 'paid') {
			if ($this->hasOtherPaidRow($order_id, $id)) {
				$this->note($order_info, sprintf($this->language->get('text_note_duplicate'), $invoice_id, $reported !== '' ? $reported : '?', $tx_text));
				$this->setStatus($id, Gateway::STATUS_REVIEW);

				return 'duplicate';
			}

			if ($parts['tx_hash'] !== '' && (string)($order_info['transaction_id'] ?? '') === '') {
				$this->model_checkout_order->editTransactionId($order_id, $parts['tx_hash']);
			}

			return 'already_paid';
		}

		// Cancelled, refunded, failed and so on: the money arrived but the order is closed.
		$this->setStatus($id, Gateway::STATUS_REVIEW);
		$this->note($order_info, sprintf($this->language->get('text_note_closed'), $invoice_id, is_string($order_info['order_status'] ?? null) ? $order_info['order_status'] : '', $tx_text));

		return 'closed_review';
	}

	/** @param array<string, mixed> $row */
	private function applyExpired(array $row): string {
		$id = (int)$row['payvify_order_id'];

		if (!$this->transition($id, Gateway::STATUS_EXPIRED, [Gateway::STATUS_PENDING, Gateway::STATUS_CONFIRMING])) {
			return 'expired';
		}

		// Note it only when this is the order's newest invoice and the order still waits.
		$latest = $this->getLatestRow((int)$row['order_id']);

		if ($latest && (int)$latest['payvify_order_id'] === $id) {
			$this->load->language('extension/payvify/payment/payvify');
			$this->load->model('checkout/order');

			$order_info = $this->model_checkout_order->getOrder((int)$row['order_id']);

			if ($order_info && (int)$order_info['order_status_id'] > 0 && $this->orderState((int)$order_info['order_status_id']) === 'awaiting') {
				$this->note($order_info, sprintf($this->language->get('text_note_expired'), (string)$row['invoice_id']));
			}
		}

		return 'expired';
	}

	/**
	 * Adds an order history note without changing the status. An order still in
	 * the "missing orders" state (status 0) is moved to the Payvify pending
	 * status, so the note is visible to the shop.
	 *
	 * @param array<string, mixed> $order_info
	 */
	private function note(array $order_info, string $comment): void {
		$status_id = (int)$order_info['order_status_id'];

		$this->model_checkout_order->addHistory((int)$order_info['order_id'], $status_id > 0 ? $status_id : $this->pendingStatusId(), $comment, false);
	}

	// ------------------------------------------------------------------
	// Order status helpers
	// ------------------------------------------------------------------

	public function orderState(int $status_id): string {
		return Gateway::orderState($status_id, $this->awaitingStatusIds(), $this->paidStatusIds());
	}

	public function pendingStatusId(): int {
		$id = (int)$this->setting('order_status_id');

		if ($id <= 0) {
			$id = (int)$this->config->get('config_order_status_id');
		}

		return $id > 0 ? $id : 1;
	}

	public function paidStatusId(): int {
		$id = (int)$this->setting('paid_status_id');

		return $id > 0 ? $id : 2;
	}

	/** @return int[] */
	private function awaitingStatusIds(): array {
		return array_values(array_unique([$this->pendingStatusId(), (int)$this->config->get('config_order_status_id')]));
	}

	/** @return int[] */
	private function paidStatusIds(): array {
		$ids = [$this->paidStatusId()];

		foreach (['config_processing_status', 'config_complete_status'] as $key) {
			$value = $this->config->get($key);

			foreach (is_array($value) ? $value : [] as $status_id) {
				if (is_scalar($status_id) && (int)$status_id > 0) {
					$ids[] = (int)$status_id;
				}
			}
		}

		return array_values(array_unique($ids));
	}

	// ------------------------------------------------------------------
	// Storage (table payvify_order, created by the admin install)
	// ------------------------------------------------------------------

	/** @return array<string, mixed> */
	public function getRow(int $id): array {
		$query = $this->db->query("SELECT * FROM `" . DB_PREFIX . "payvify_order` WHERE `payvify_order_id` = '" . (int)$id . "'");

		return $query->row;
	}

	/** @return array<string, mixed> */
	public function getRowByInvoiceId(string $invoice_id): array {
		$query = $this->db->query("SELECT * FROM `" . DB_PREFIX . "payvify_order` WHERE `invoice_id` = '" . $this->db->escape($invoice_id) . "' LIMIT 1");

		return $query->row;
	}

	/** @return array<string, mixed> */
	public function getLatestRow(int $order_id): array {
		$query = $this->db->query("SELECT * FROM `" . DB_PREFIX . "payvify_order` WHERE `order_id` = '" . (int)$order_id . "' ORDER BY `payvify_order_id` DESC LIMIT 1");

		return $query->row;
	}

	/** @return array<string, mixed> */
	public function findRowByReturnKey(int $order_id, string $key): array {
		if (!Gateway::isValidToken($key)) {
			return [];
		}

		$query = $this->db->query("SELECT * FROM `" . DB_PREFIX . "payvify_order` WHERE `order_id` = '" . (int)$order_id . "' ORDER BY `payvify_order_id` DESC LIMIT 50");

		foreach ($query->rows as $row) {
			if (is_string($row['return_key']) && $row['return_key'] !== '' && hash_equals($row['return_key'], $key)) {
				return $row;
			}
		}

		return [];
	}

	/** @return array<int, array<string, mixed>> */
	public function getCheckableRows(int $order_id): array {
		$query = $this->db->query("SELECT * FROM `" . DB_PREFIX . "payvify_order` WHERE `order_id` = '" . (int)$order_id . "' AND `status` IN ('pending', 'confirming', 'expired', 'replaced') ORDER BY `payvify_order_id` DESC LIMIT 10");

		return $query->rows;
	}

	/** @return array<int, array<string, mixed>> */
	public function getPollRows(int $limit): array {
		$awaiting = array_merge([0], $this->awaitingStatusIds());

		$query = $this->db->query("SELECT `p`.* FROM `" . DB_PREFIX . "payvify_order` `p` INNER JOIN `" . DB_PREFIX . "order` `o` ON (`o`.`order_id` = `p`.`order_id`) WHERE `p`.`status` IN ('pending', 'confirming', 'expired', 'replaced') AND `p`.`created_at` >= '" . (int)(time() - Gateway::POLL_WINDOW) . "' AND `o`.`order_status_id` IN (" . implode(',', array_map('intval', $awaiting)) . ") ORDER BY `p`.`checked_at` ASC, `p`.`payvify_order_id` ASC LIMIT " . max(1, (int)$limit));

		return $query->rows;
	}

	/** @param array<string, mixed> $row */
	public function addRow(array $row): int {
		$now = time();

		$this->db->query("INSERT INTO `" . DB_PREFIX . "payvify_order` (`order_id`, `store_id`, `invoice_id`, `payment_url`, `return_key`, `amount`, `amount_currency`, `order_amount`, `order_currency`, `rate`, `network`, `currency`, `status`, `expires_at`, `created_at`, `updated_at`, `checked_at`) VALUES ('" . (int)$row['order_id'] . "', '" . (int)$row['store_id'] . "', '" . $this->db->escape((string)$row['invoice_id']) . "', '" . $this->db->escape((string)$row['payment_url']) . "', '" . $this->db->escape((string)$row['return_key']) . "', '" . $this->db->escape(number_format((float)$row['amount'], 2, '.', '')) . "', '" . $this->db->escape((string)$row['amount_currency']) . "', '" . $this->db->escape(number_format((float)$row['order_amount'], 4, '.', '')) . "', '" . $this->db->escape((string)$row['order_currency']) . "', '" . $this->db->escape(number_format((float)$row['rate'], 12, '.', '')) . "', '" . $this->db->escape((string)$row['network']) . "', '" . $this->db->escape((string)$row['currency']) . "', '" . $this->db->escape((string)$row['status']) . "', '" . (int)$row['expires_at'] . "', '" . $now . "', '" . $now . "', '0')");

		return $this->db->getLastId();
	}

	public function touchChecked(int $id): void {
		$this->db->query("UPDATE `" . DB_PREFIX . "payvify_order` SET `checked_at` = '" . time() . "' WHERE `payvify_order_id` = '" . (int)$id . "'");
	}

	/**
	 * Moves an invoice to $to only if it is in one of $from. Returns whether this
	 * call made the change, which makes it a claim: of two requests applying the
	 * same payment, only one sees true.
	 *
	 * @param string[]              $from
	 * @param array<string, scalar> $fields extra columns to set
	 */
	private function transition(int $id, string $to, array $from, array $fields = []): bool {
		$set = "`status` = '" . $this->db->escape($to) . "', `updated_at` = '" . time() . "'";

		foreach ($fields as $column => $value) {
			if (preg_match('/^[a-z_]+$/', $column)) {
				$set .= ", `" . $column . "` = '" . $this->db->escape((string)$value) . "'";
			}
		}

		$in = implode(', ', array_map(function (string $status): string {
			return "'" . $this->db->escape($status) . "'";
		}, $from));

		$this->db->query("UPDATE `" . DB_PREFIX . "payvify_order` SET " . $set . " WHERE `payvify_order_id` = '" . (int)$id . "' AND `status` IN (" . $in . ")");

		return $this->db->countAffected() > 0;
	}

	private function setStatus(int $id, string $status): void {
		$this->db->query("UPDATE `" . DB_PREFIX . "payvify_order` SET `status` = '" . $this->db->escape($status) . "', `updated_at` = '" . time() . "' WHERE `payvify_order_id` = '" . (int)$id . "'");
	}

	private function hasOtherPaidRow(int $order_id, int $id): bool {
		$query = $this->db->query("SELECT `payvify_order_id` FROM `" . DB_PREFIX . "payvify_order` WHERE `order_id` = '" . (int)$order_id . "' AND `payvify_order_id` <> '" . (int)$id . "' AND `status` IN ('paid', 'review') LIMIT 1");

		return (bool)$query->num_rows;
	}

	/**
	 * Serializes checkout requests for one order (double clicks), where the
	 * database supports it. The wait is longer than the invoice request timeout,
	 * so a second click waits for the first invoice and then reuses it.
	 */
	public function lock(int $order_id): bool {
		try {
			$query = $this->db->query("SELECT GET_LOCK('" . $this->db->escape($this->lockName($order_id)) . "', " . (Gateway::CREATE_TIMEOUT + 5) . ") AS `locked`");

			return isset($query->row['locked']) && (int)$query->row['locked'] === 1;
		} catch (\Throwable $e) {
			return false;
		}
	}

	public function unlock(int $order_id): void {
		try {
			$this->db->query("SELECT RELEASE_LOCK('" . $this->db->escape($this->lockName($order_id)) . "') AS `released`");
		} catch (\Throwable $e) {
			// Locks are released with the connection anyway.
		}
	}

	private function lockName(int $order_id): string {
		$scope = (defined('DB_DATABASE') ? DB_DATABASE : '') . '|' . DB_PREFIX;

		return 'payvify_' . substr(md5($scope), 0, 12) . '_' . (int)$order_id;
	}

	/** Claims the next run of the token-protected check URL (at most one per minute). */
	public function claimCronSlot(int $seconds): bool {
		$last = $this->cache->get('payvify_cron_run');

		if (is_string($last) && ctype_digit($last) && time() - (int)$last < $seconds) {
			return false;
		}

		$this->cache->set('payvify_cron_run', (string)time(), $seconds * 2);

		return true;
	}

	// ------------------------------------------------------------------
	// Logging (never the API key or webhook secret)
	// ------------------------------------------------------------------

	public function debug(string $message): void {
		if ($this->setting('debug') === '1') {
			$this->writeLog('payvify.log', 'DEBUG ' . $message);
		}
	}

	public function logError(string $message): void {
		$this->writeLog('payvify.log', 'ERROR ' . $message);

		$error_file = $this->config->get('config_error_filename');

		if (is_string($error_file) && preg_match('/^[A-Za-z0-9._-]+$/', $error_file)) {
			$this->writeLog($error_file, 'Payvify: ' . $message);
		}
	}

	/**
	 * OpenCart turns any PHP warning into a redirect to its error page, so the
	 * log is written only when the file can be written.
	 */
	private function writeLog(string $file, string $message): void {
		if (!defined('DIR_LOGS')) {
			return;
		}

		$path = DIR_LOGS . $file;

		try {
			if (is_file($path) ? !is_writable($path) : !(is_dir(DIR_LOGS) && is_writable(DIR_LOGS))) {
				return;
			}

			if ($file === 'payvify.log' && is_file($path) && filesize($path) > 5242880 && is_writable(DIR_LOGS)) {
				rename($path, DIR_LOGS . 'payvify.old.log');
			}

			file_put_contents($path, date('Y-m-d H:i:s') . ' - ' . Gateway::cleanText($message, 2000) . "\n", FILE_APPEND | LOCK_EX);
		} catch (\Throwable $e) {
			// Logging must never break a checkout or a webhook.
		}
	}

	// ------------------------------------------------------------------
	// Small helpers
	// ------------------------------------------------------------------

	private function setting(string $key): string {
		$value = $this->config->get('payment_payvify_' . $key);

		return is_scalar($value) ? (string)$value : '';
	}

	private function sessionCurrency(): string {
		$currency = $this->session->data['currency'] ?? $this->config->get('config_currency');

		return is_string($currency) ? $currency : '';
	}

	/** USD value of one unit of the store's default currency, or 0 when OpenCart has no USD rate. */
	private function usdPerDefault(): float {
		if (!$this->currency->has('USD')) {
			return 0.0;
		}

		$default = $this->config->get('config_currency');
		$usd = (float)$this->currency->getValue('USD');
		$base = is_string($default) && $this->currency->has($default) ? (float)$this->currency->getValue($default) : 0.0;

		return $usd > 0 && $base > 0 ? $usd / $base : 0.0;
	}

	private function decimals(string $code): int {
		return $code !== '' && $this->currency->has($code) ? (int)$this->currency->getDecimalPlace($code) : 2;
	}

	/** @param array<string, mixed> $address */
	private function inGeoZone(array $address): bool {
		$geo_zone_id = (int)$this->config->get('payment_payvify_geo_zone_id');

		if (!$geo_zone_id || !isset($address['country_id'])) {
			return true;
		}

		$query = $this->db->query("SELECT `zone_to_geo_zone_id` FROM `" . DB_PREFIX . "zone_to_geo_zone` WHERE `geo_zone_id` = '" . (int)$geo_zone_id . "' AND `country_id` = '" . (int)$address['country_id'] . "' AND (`zone_id` = '" . (int)($address['zone_id'] ?? 0) . "' OR `zone_id` = '0') LIMIT 1");

		return (bool)$query->num_rows;
	}

	/** @param array<string, mixed> $order_info */
	private function storeUrl(array $order_info): string {
		$url = is_string($order_info['store_url'] ?? null) ? $order_info['store_url'] : '';

		if ($url === '') {
			$url = (string)$this->config->get('config_url');
		}

		return rtrim($url, '/') . '/';
	}

	private function platformVersion(): string {
		return defined('VERSION') ? (string)VERSION : '';
	}
}
