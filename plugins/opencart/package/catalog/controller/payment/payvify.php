<?php
/**
 * Payvify for OpenCart 1.0.0: storefront controller.
 *
 * Routes (OpenCart 4.0.2+ method separator "."):
 *   extension/payvify/payment/payvify          confirm button on the checkout page
 *   extension/payvify/payment/payvify.confirm  creates or reuses the invoice, returns {redirect}
 *   extension/payvify/payment/payvify.callback webhook from Payvify (POST, signed)
 *   extension/payvify/payment/payvify.return   where Payvify sends the customer back
 *   extension/payvify/payment/payvify.cron     scheduled status check (OpenCart cron, or the URL with its token)
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT
 * @link      https://payvify.io/integrations/opencart
 */
namespace Opencart\Catalog\Controller\Extension\Payvify\Payment;

use Opencart\System\Library\Extension\Payvify\Gateway;

if (!defined('DIR_OPENCART')) {
	exit;
}

if (!class_exists('\Opencart\System\Library\Extension\Payvify\Gateway')) {
	require_once(__DIR__ . '/../../../system/library/gateway.php');
}

class Payvify extends \Opencart\System\Engine\Controller {
	/**
	 * The confirm button shown in the checkout's confirm step.
	 */
	public function index(): string {
		$this->load->language('extension/payvify/payment/payvify');
		$this->load->model('extension/payvify/payment/payvify');

		$description = (string)$this->config->get('payment_payvify_description');

		// Settings are stored HTML-escaped by OpenCart, so they are printed as they are.
		$data['title'] = $this->model_extension_payvify_payment_payvify->title();
		$data['description'] = $description !== '' ? nl2br($description) : $this->language->get('text_description');
		$data['confirm_url'] = htmlspecialchars($this->url->link('extension/payvify/payment/payvify.confirm', 'language=' . $this->config->get('config_language'), true), ENT_QUOTES, 'UTF-8');

		return $this->load->view('extension/payvify/payment/payvify', $data);
	}

	/**
	 * Called by the confirm button: returns {"redirect": payment URL} or {"error": text}.
	 */
	public function confirm(): void {
		$this->load->language('extension/payvify/payment/payvify');

		try {
			$json = $this->startPayment();
		} catch (\Throwable $e) {
			$this->load->model('extension/payvify/payment/payvify');
			$this->model_extension_payvify_payment_payvify->logError('Checkout failed: ' . $e->getMessage());

			$json = ['error' => $this->language->get('error_start')];
		}

		$this->response->addHeader('Content-Type: application/json');
		$this->response->setOutput(json_encode($json));
	}

	/**
	 * Webhook. The signature is checked before anything else is read; every
	 * answer is JSON and none redirects.
	 */
	public function callback(): void {
		$this->load->model('extension/payvify/payment/payvify');

		$model = $this->model_extension_payvify_payment_payvify;

		try {
			$method = $this->request->server['REQUEST_METHOD'] ?? '';

			if (!is_string($method) || strtoupper($method) !== 'POST') {
				$this->respond(405, ['error' => 'Use POST.'], ['Allow: POST']);

				return;
			}

			$raw = $this->rawBody();
			$secret = $model->webhookSecret();

			if ($secret === '' || !Gateway::verifySignature($raw, $this->signatureHeader(), $secret)) {
				$model->debug('Webhook refused: the signature is missing or wrong.');
				$this->respond(401, ['error' => 'Invalid signature.']);

				return;
			}

			$payload = Gateway::decodeObject($raw);

			if ($payload === null) {
				$this->respond(400, ['error' => 'Malformed JSON.']);

				return;
			}

			if (!Gateway::isFreshTimestamp($payload['timestamp'] ?? null, time())) {
				$model->debug('Webhook refused: the timestamp is missing or more than 15 minutes from now.');
				$this->respond(400, ['error' => 'Missing or stale timestamp.']);

				return;
			}

			$order_id = Gateway::parseOrderId($payload['order_id'] ?? null);
			$invoice_id = is_string($payload['invoice_id'] ?? null) ? $payload['invoice_id'] : '';
			$row = $order_id > 0 && Gateway::isValidInvoiceId($invoice_id) ? $model->getRowByInvoiceId($invoice_id) : [];

			if (!$row || (int)$row['order_id'] !== $order_id) {
				$model->debug('Webhook refused: invoice ' . Gateway::cleanText($invoice_id, 70) . ' is not the invoice stored for order ' . $order_id . '.');
				$this->respond(400, ['error' => 'This invoice does not belong to this order.']);

				return;
			}

			$result = $model->applyInvoiceState($row, $payload, 'webhook');

			$model->debug('Webhook for invoice ' . $invoice_id . ' (order ' . $order_id . '): ' . $result . '.');

			$this->respond(200, ['received' => true, 'result' => $result]);
		} catch (\Throwable $e) {
			$model->logError('Webhook failed: ' . $e->getMessage());

			$this->respond(500, ['error' => 'The store could not record this update.']);
		}
	}

	/**
	 * success_url of every invoice. Checks the invoice, then sends the customer
	 * to the order confirmation, back to the payment page, or to the cart.
	 */
	public function return(): void {
		$this->load->language('extension/payvify/payment/payvify');
		$this->load->model('extension/payvify/payment/payvify');

		$model = $this->model_extension_payvify_payment_payvify;
		$language = (string)$this->config->get('config_language');
		$order_id = (int)($this->request->get['order_id'] ?? 0);
		$key = $this->request->get['key'] ?? '';
		$target = $this->url->link('checkout/cart', 'language=' . $language, true);

		try {
			$row = $order_id > 0 && is_string($key) ? $model->findRowByReturnKey($order_id, $key) : [];

			if (!$row) {
				// Unknown link: nothing is checked or revealed.
				$target = $this->url->link('common/home', 'language=' . $language, true);
			} else {
				if (in_array((string)$row['status'], [Gateway::STATUS_PENDING, Gateway::STATUS_CONFIRMING, Gateway::STATUS_EXPIRED, Gateway::STATUS_REPLACED], true)) {
					$model->checkInvoice($row, 'return page');
					$row = $model->getRow((int)$row['payvify_order_id']);
				}

				$this->load->model('checkout/order');

				$order_info = $this->model_checkout_order->getOrder($order_id);
				$state = $order_info ? $model->orderState((int)$order_info['order_status_id']) : 'closed';
				$status = (string)($row['status'] ?? '');

				if ($state === 'paid' || in_array($status, [Gateway::STATUS_PAID, Gateway::STATUS_REVIEW, Gateway::STATUS_UNVERIFIED, Gateway::STATUS_CONFIRMING], true)) {
					$session_order = (int)($this->session->data['order_id'] ?? 0);

					// checkout/success empties the cart of the session's order; do not empty a different one.
					if ($session_order === 0 || $session_order === $order_id) {
						$target = $this->url->link('checkout/success', 'language=' . $language, true);
					} else {
						$target = $this->url->link('common/home', 'language=' . $language, true);
					}
				} elseif ($row && Gateway::isOpenInvoice($row, time()) && Gateway::isSafeRedirectUrl((string)$row['payment_url'])) {
					$target = (string)$row['payment_url'];
				} else {
					$this->session->data['error'] = $this->language->get('error_expired');
				}
			}
		} catch (\Throwable $e) {
			$model->logError('Return page failed for order ' . $order_id . ': ' . $e->getMessage());
		}

		$this->response->redirect($target);
	}

	/**
	 * Scheduled check of unpaid invoices. Runs from OpenCart's cron (Extensions >
	 * Cron Jobs, registered on install, hourly) or from the check URL shown in
	 * the settings, which needs its token: ?token=...[&order_id=...].
	 */
	public function cron(int $cron_id = 0, string $code = '', string $cycle = '', string $date_added = '', string $date_modified = ''): void {
		$internal = func_num_args() > 0;

		$this->load->model('extension/payvify/payment/payvify');

		$model = $this->model_extension_payvify_payment_payvify;

		try {
			$order_id = 0;

			if (!$internal) {
				$token = $this->request->get['token'] ?? '';
				$saved = $model->cronToken();

				if ($saved === '' || !is_string($token) || !hash_equals($saved, $token)) {
					$this->respond(403, ['error' => 'Invalid token.']);

					return;
				}

				$order_id = (int)($this->request->get['order_id'] ?? 0);

				if ($order_id <= 0 && !$model->claimCronSlot(60)) {
					$this->respond(200, ['checked' => 0, 'skipped' => 'A check ran less than a minute ago.'], ['Access-Control-Allow-Origin: *']);

					return;
				}
			}

			if (!$this->config->get('payment_payvify_status') && $order_id <= 0) {
				if (!$internal) {
					$this->respond(200, ['checked' => 0, 'skipped' => 'Payvify is disabled.'], ['Access-Control-Allow-Origin: *']);
				}

				return;
			}

			$summary = $model->poll(max(0, $order_id));

			if (!$internal) {
				$this->respond(200, $summary, ['Access-Control-Allow-Origin: *']);
			}
		} catch (\Throwable $e) {
			$model->logError('Scheduled check failed: ' . $e->getMessage());

			if (!$internal) {
				$this->respond(500, ['error' => 'The check failed. See the Payvify log in the extension settings.'], ['Access-Control-Allow-Origin: *']);
			}
		}
	}

	/**
	 * @return array<string, string>
	 */
	private function startPayment(): array {
		$this->load->model('extension/payvify/payment/payvify');
		$this->load->model('checkout/order');

		$model = $this->model_extension_payvify_payment_payvify;
		$language = (string)$this->config->get('config_language');

		if (!isset($this->session->data['order_id'])) {
			return ['error' => $this->language->get('error_order')];
		}

		if (!isset($this->session->data['payment_method']['code']) || $this->session->data['payment_method']['code'] !== Gateway::PAYMENT_CODE) {
			return ['error' => $this->language->get('error_payment_method')];
		}

		if (!$this->config->get('payment_payvify_status') || !$model->isConfigured()) {
			$model->logError('Checkout stopped: the extension is disabled or the API key, webhook secret or Payvify URL is missing.');

			return ['error' => $this->language->get('error_start')];
		}

		$order_id = (int)$this->session->data['order_id'];
		$order_info = $this->model_checkout_order->getOrder($order_id);

		if (!$order_info) {
			unset($this->session->data['order_id']);

			return ['redirect' => $this->url->link('checkout/failure', 'language=' . $language, true)];
		}

		$order_method = $order_info['payment_method']['code'] ?? '';

		if ($order_method !== Gateway::PAYMENT_CODE) {
			return ['error' => $this->language->get('error_payment_method')];
		}

		$state = $model->orderState((int)$order_info['order_status_id']);

		if ($state === 'paid') {
			return ['redirect' => $this->url->link('checkout/success', 'language=' . $language, true)];
		}

		if ($state === 'closed') {
			return ['error' => $this->language->get('error_order_closed')];
		}

		// OpenCart 4 (4.0.2 and 4.1) keeps an order that already has a status in the session and
		// stops updating it when the cart changes; never take payment for an order that no longer
		// matches the cart.
		if ((int)$order_info['order_status_id'] > 0 && !$this->cartMatchesOrder($order_info)) {
			unset($this->session->data['order_id']);

			$this->session->data['error'] = $this->language->get('error_cart_changed');

			return ['redirect' => $this->url->link('checkout/cart', 'language=' . $language, true)];
		}

		$amount = $model->getInvoiceAmount($order_info);

		if (!$amount) {
			$model->logError('Order ' . $order_id . ': no invoice for ' . Gateway::cleanText((string)$order_info['currency_code'], 3) . ' because OpenCart has no USD exchange rate. Add USD under System > Localisation > Currencies.');

			return ['error' => $this->language->get('error_currency')];
		}

		$locked = $model->lock($order_id);

		try {
			$result = $model->openInvoice($order_info, $amount);
		} finally {
			if ($locked) {
				$model->unlock($order_id);
			}
		}

		if (!empty($result['ok']) && !empty($result['paid'])) {
			// The status check before a new invoice found the payment: nothing more to pay.
			return ['redirect' => $this->url->link('checkout/success', 'language=' . $language, true)];
		}

		if (empty($result['ok']) || empty($result['payment_url'])) {
			return ['error' => $this->language->get('error_start')];
		}

		return ['redirect' => $result['payment_url']];
	}

	/**
	 * Whether the session cart still holds what the order was made from.
	 *
	 * @param array<string, mixed> $order_info
	 */
	private function cartMatchesOrder(array $order_info): bool {
		try {
			if (($this->session->data['currency'] ?? '') !== $order_info['currency_code']) {
				return false;
			}

			$this->load->model('checkout/cart');

			$totals = [];
			$taxes = $this->cart->getTaxes();
			$total = 0;

			($this->model_checkout_cart->getTotals)($totals, $taxes, $total);

			if (abs((float)$total - (float)$order_info['total']) >= 0.005) {
				return false;
			}

			$cart = [];

			foreach ($this->cart->getProducts() as $product) {
				$cart[] = (int)$product['product_id'] . 'x' . (int)$product['quantity'];
			}

			$ordered = [];

			foreach ($this->model_checkout_order->getProducts((int)$order_info['order_id']) as $product) {
				$ordered[] = (int)$product['product_id'] . 'x' . (int)$product['quantity'];
			}

			sort($cart);
			sort($ordered);

			return $cart === $ordered;
		} catch (\Throwable $e) {
			// When the cart cannot be compared, do not block the payment.
			return true;
		}
	}

	private function signatureHeader(): string {
		$value = $this->request->server['HTTP_X_PAYVIFY_SIGNATURE'] ?? '';

		if (is_string($value) && $value !== '') {
			// OpenCart HTML-escapes request values; a real signature has no special characters.
			return html_entity_decode($value, ENT_QUOTES, 'UTF-8');
		}

		if (function_exists('getallheaders')) {
			$headers = getallheaders();

			foreach (is_array($headers) ? $headers : [] as $name => $header) {
				if (is_string($name) && strtolower($name) === 'x-payvify-signature' && is_string($header)) {
					return $header;
				}
			}
		}

		return '';
	}

	/** The webhook body exactly as received (the signature covers these bytes). */
	protected function rawBody(): string {
		$raw = file_get_contents('php://input');

		return is_string($raw) ? $raw : '';
	}

	protected function sendStatus(int $status): void {
		http_response_code($status);
	}

	/**
	 * @param array<string, mixed> $body
	 * @param string[]             $headers
	 */
	private function respond(int $status, array $body, array $headers = []): void {
		$this->sendStatus($status);

		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->addHeader('Cache-Control: no-store');
		$this->response->addHeader('X-Robots-Tag: noindex');

		foreach ($headers as $header) {
			$this->response->addHeader($header);
		}

		$this->response->setOutput(json_encode($body));
	}
}
