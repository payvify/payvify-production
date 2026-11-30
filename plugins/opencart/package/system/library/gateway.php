<?php
/**
 * Payvify for OpenCart 1.0.0
 *
 * The rules shared by the admin and storefront code: settings validation,
 * webhook signature and freshness, amount conversion and checks, the coin
 * list and the HTTP client. Plain PHP with no OpenCart calls, so it can be
 * tested on its own.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT (see the LICENSE notice at the end of this file)
 * @link      https://payvify.io/integrations/opencart
 */
namespace Opencart\System\Library\Extension\Payvify;

if (!defined('DIR_OPENCART')) {
	exit;
}

final class Gateway {
	public const VERSION = '1.0.0';
	public const DEFAULT_URL = 'https://payvify.io';
	public const PAYMENT_CODE = 'payvify.payvify';

	/** A webhook older or newer than this (seconds) is refused. */
	public const TIMESTAMP_TOLERANCE = 900;
	/** Largest difference accepted between the paid amount and the order total. */
	public const AMOUNT_TOLERANCE = 0.01;
	public const CREATE_TIMEOUT = 20;
	/** An open invoice is reused only while it has more than this many seconds left. */
	public const REUSE_MARGIN = 120;
	public const POLL_TIMEOUT = 10;
	/** Most invoices checked in one scheduled run. */
	public const POLL_LIMIT = 20;
	/** Invoices created longer ago than this (seconds) are no longer checked. */
	public const POLL_WINDOW = 172800;
	public const MAX_BODY_BYTES = 1048576;

	public const STATUS_PENDING = 'pending';
	public const STATUS_CONFIRMING = 'confirming';
	public const STATUS_EXPIRED = 'expired';
	public const STATUS_PAID = 'paid';
	/** Paid, but the order needs a person to look at it (amount or order state). */
	public const STATUS_REVIEW = 'review';
	/** Paid according to Payvify, but the EUR amount was not in the update. */
	public const STATUS_UNVERIFIED = 'unverified';
	/** Superseded by a newer invoice because the order total changed. */
	public const STATUS_REPLACED = 'replaced';

	/** Every mainnet network and coin pair Payvify accepts. */
	public const RAILS = [
		'base:USDC'     => 'USDC on Base',
		'base:USDT'     => 'USDT on Base',
		'base:EURC'     => 'EURC on Base',
		'base:ETH'      => 'ETH on Base',
		'polygon:USDC'  => 'USDC on Polygon',
		'polygon:USDT'  => 'USDT on Polygon',
		'polygon:POL'   => 'POL on Polygon',
		'arbitrum:USDC' => 'USDC on Arbitrum One',
		'arbitrum:USDT' => 'USDT on Arbitrum One',
		'arbitrum:ETH'  => 'ETH on Arbitrum One',
		'bsc:USDC'      => 'USDC on BNB Smart Chain',
		'bsc:USDT'      => 'USDT on BNB Smart Chain',
		'bsc:BNB'       => 'BNB on BNB Smart Chain',
		'solana:USDC'   => 'USDC on Solana',
		'solana:USDT'   => 'USDT on Solana',
		'solana:EURC'   => 'EURC on Solana',
		'solana:SOL'    => 'SOL on Solana',
		'bitcoin:BTC'   => 'Bitcoin (BTC)',
		'litecoin:LTC'  => 'Litecoin (LTC)',
		'dogecoin:DOGE' => 'Dogecoin (DOGE)',
		'tron:USDT'     => 'USDT on TRON (TRC-20)',
		'tron:TRX'      => 'TRON (TRX)',
	];

	public const NETWORK_NAMES = [
		'base'     => 'Base',
		'polygon'  => 'Polygon',
		'arbitrum' => 'Arbitrum One',
		'bsc'      => 'BNB Smart Chain',
		'solana'   => 'Solana',
		'bitcoin'  => 'Bitcoin',
		'litecoin' => 'Litecoin',
		'dogecoin' => 'Dogecoin',
		'tron'     => 'TRON',
	];

	public const EXPLORERS = [
		'base'     => 'https://basescan.org/tx/',
		'polygon'  => 'https://polygonscan.com/tx/',
		'arbitrum' => 'https://arbiscan.io/tx/',
		'bsc'      => 'https://bscscan.com/tx/',
		'solana'   => 'https://solscan.io/tx/',
		'bitcoin'  => 'https://mempool.space/tx/',
		'litecoin' => 'https://litecoinspace.org/tx/',
		'dogecoin' => 'https://dogechain.com/tx/',
		'tron'     => 'https://tronscan.org/#/transaction/',
	];

	public const DEFAULT_TITLE = 'Pay with crypto';
	public const DEFAULT_DESCRIPTION = 'Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant\'s wallet.';

	private const LOCAL_TEST_HOSTS = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'];

	// ------------------------------------------------------------------
	// Credentials and identifiers
	// ------------------------------------------------------------------

	public static function isValidApiKey(string $key): bool {
		return preg_match('/^pvf_live_[a-f0-9]{48}$/', $key) === 1;
	}

	public static function isValidWebhookSecret(string $secret): bool {
		return preg_match('/^whsec_[a-f0-9]{48}$/', $secret) === 1;
	}

	/** 'api_key' or 'webhook_secret'. */
	public static function isValidCredential(string $kind, string $value): bool {
		return $kind === 'api_key' ? self::isValidApiKey($value) : ($kind === 'webhook_secret' && self::isValidWebhookSecret($value));
	}

	public static function isValidInvoiceId(string $id): bool {
		return preg_match('/^inv_[A-Za-z0-9]{6,64}$/', $id) === 1;
	}

	public static function isValidToken(string $token): bool {
		return preg_match('/^[a-f0-9]{32}$/', $token) === 1;
	}

	public static function newToken(): string {
		return bin2hex(random_bytes(16));
	}

	/**
	 * The key in an invoice's success_url (the return page finds the invoice with
	 * it). It is derived from the order and the invoice the new one replaces, so a
	 * repeated request for the same order is the same request and Payvify hands
	 * back the invoice it already holds open instead of creating a second one. It
	 * cannot be guessed without the webhook secret.
	 */
	public static function returnKey(int $orderId, string $replaces, string $secret): string {
		return substr(hash_hmac('sha256', 'payvify-return|' . $orderId . '|' . $replaces, $secret), 0, 32);
	}

	/** The last characters of a saved secret, so an admin can tell which one is stored. */
	public static function secretHint(string $secret): string {
		return strlen($secret) > 12 ? substr($secret, -4) : '';
	}

	// ------------------------------------------------------------------
	// Payvify URL
	// ------------------------------------------------------------------

	/**
	 * Normalizes the Payvify URL an admin typed. It must be https (plain http is
	 * accepted only for localhost and host.docker.internal, for testing), with no
	 * user, query or fragment. The trailing slash is removed. Returns '' when the
	 * URL is not acceptable.
	 */
	public static function normalizeBaseUrl(string $url): string {
		$url = trim($url);

		if ($url === '' || strlen($url) > 200) {
			return '';
		}

		if (!preg_match('#^(https?)://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::([0-9]{1,5}))?(/[A-Za-z0-9._~%/-]*)?$#i', $url, $match)) {
			return '';
		}

		$scheme = strtolower($match[1]);
		$host = strtolower($match[2]);
		$port = isset($match[3]) ? $match[3] : '';
		$path = isset($match[4]) ? rtrim($match[4], '/') : '';

		if ($host === '' || $host[0] === '.' || substr($host, -1) === '.' || strpos($host, '..') !== false) {
			return '';
		}

		if ($scheme === 'http' && !self::isLocalTestHost($host)) {
			return '';
		}

		if ($port !== '' && ((int)$port < 1 || (int)$port > 65535)) {
			return '';
		}

		return $scheme . '://' . $host . ($port !== '' ? ':' . (int)$port : '') . $path;
	}

	public static function isLocalTestHost(string $host): bool {
		return in_array(strtolower(trim($host, '[]')), self::LOCAL_TEST_HOSTS, true);
	}

	/**
	 * Whether answers from this URL can be trusted for payment status: https, or
	 * one of the local test hosts an admin can set for testing.
	 */
	public static function isAuthoritativeBaseUrl(string $url): bool {
		return self::normalizeBaseUrl($url) !== '' && self::normalizeBaseUrl($url) === $url;
	}

	/** True for an http(s) URL the customer can be sent to (https unless it is a local test host). */
	public static function isSafeRedirectUrl(string $url): bool {
		if (strlen($url) > 1000 || !preg_match('~^(https?)://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?(/[^\s"\'<>\\\\]*)?$~i', $url, $match)) {
			return false;
		}

		return strtolower($match[1]) === 'https' || self::isLocalTestHost($match[2]);
	}

	// ------------------------------------------------------------------
	// Coins
	// ------------------------------------------------------------------

	/** '' (the customer chooses on the Payvify page) or one of the 22 pairs. */
	public static function isValidRail(string $rail): bool {
		return $rail === '' || isset(self::RAILS[$rail]);
	}

	/**
	 * The network and currency to send for a pair, or [] when the customer
	 * chooses (or the value is not a known pair).
	 *
	 * @return array{network?: string, currency?: string}
	 */
	public static function railParts(string $rail): array {
		if (!isset(self::RAILS[$rail])) {
			return [];
		}

		$parts = explode(':', $rail, 2);

		return ['network' => $parts[0], 'currency' => $parts[1]];
	}

	public static function networkName(mixed $network): string {
		return is_string($network) && isset(self::NETWORK_NAMES[$network]) ? self::NETWORK_NAMES[$network] : '';
	}

	public static function explorerUrl(string $network, string $txHash): string {
		if (!isset(self::EXPLORERS[$network]) || self::cleanTxHash($txHash) === '') {
			return '';
		}

		return self::EXPLORERS[$network] . $txHash;
	}

	// ------------------------------------------------------------------
	// Webhooks
	// ------------------------------------------------------------------

	public static function sign(string $rawBody, string $secret): string {
		return 'sha256=' . hash_hmac('sha256', $rawBody, $secret);
	}

	/** The X-Payvify-Signature header must equal "sha256=" + HMAC-SHA256(raw body, secret). */
	public static function verifySignature(string $rawBody, string $header, string $secret): bool {
		$header = trim($header);

		if ($secret === '' || $header === '' || strlen($header) > 200) {
			return false;
		}

		return hash_equals(self::sign($rawBody, $secret), $header);
	}

	/** The signed `timestamp` must be an ISO 8601 time within 15 minutes of now. */
	public static function isFreshTimestamp(mixed $timestamp, int $now): bool {
		if (!is_string($timestamp) || strlen($timestamp) > 40) {
			return false;
		}

		if (!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$/', $timestamp)) {
			return false;
		}

		try {
			$time = (new \DateTimeImmutable($timestamp))->getTimestamp();
		} catch (\Exception $e) {
			return false;
		}

		return abs($now - $time) <= self::TIMESTAMP_TOLERANCE;
	}

	/**
	 * Decodes a JSON object. Returns null for anything else (invalid JSON, a list,
	 * a scalar, an empty or oversized body).
	 *
	 * @return array<string, mixed>|null
	 */
	public static function decodeObject(string $raw): ?array {
		if ($raw === '' || strlen($raw) > self::MAX_BODY_BYTES) {
			return null;
		}

		$data = json_decode($raw, true, 32);

		if (!is_array($data) || !$data) {
			return null;
		}

		$index = 0;

		foreach (array_keys($data) as $key) {
			if ($key !== $index++) {
				return $data;
			}
		}

		// Sequential keys only: a JSON list, not an object.
		return null;
	}

	/** Order ids are positive integers sent as strings. */
	public static function parseOrderId(mixed $value): int {
		if (is_int($value)) {
			return $value > 0 ? $value : 0;
		}

		if (is_string($value) && preg_match('/^[1-9][0-9]{0,9}$/', $value)) {
			return (int)$value;
		}

		return 0;
	}

	// ------------------------------------------------------------------
	// Amounts
	// ------------------------------------------------------------------

	/**
	 * The amount to ask Payvify for. USD and EUR orders are sent as they are.
	 * Other currencies are converted to USD with the store's own rates:
	 * $usdPerDefault is the value of 1 unit of the default currency in USD
	 * (OpenCart: value of USD / value of the default currency), $currencyValue
	 * the order's own rate (OpenCart order `currency_value`).
	 *
	 * Returns null when the amount cannot be worked out (no USD rate, bad input).
	 *
	 * @return array{amount: float, amount_currency: string, order_amount: float, order_currency: string, rate: float}|null
	 */
	public static function invoiceAmount(float $total, string $orderCurrency, float $currencyValue, int $orderDecimals, float $usdPerDefault): ?array {
		$orderCurrency = strtoupper(trim($orderCurrency));

		if (!preg_match('/^[A-Z]{3}$/', $orderCurrency) || !is_finite($total) || $total <= 0 || !is_finite($currencyValue) || $currencyValue <= 0) {
			return null;
		}

		$decimals = max(0, min(8, $orderDecimals));
		$orderAmount = round($total * $currencyValue, $decimals);

		if ($orderAmount <= 0) {
			return null;
		}

		if ($orderCurrency === 'USD' || $orderCurrency === 'EUR') {
			return [
				'amount'          => round($orderAmount, 2),
				'amount_currency' => $orderCurrency,
				'order_amount'    => $orderAmount,
				'order_currency'  => $orderCurrency,
				'rate'            => 1.0
			];
		}

		if (!is_finite($usdPerDefault) || $usdPerDefault <= 0) {
			return null;
		}

		// Stored with 12 decimals; computing with the stored value keeps later checks exact.
		$rate = (float)number_format($usdPerDefault / $currencyValue, 12, '.', '');

		if ($rate <= 0) {
			return null;
		}

		$amount = round($orderAmount * $rate, 2);

		if ($amount <= 0) {
			return null;
		}

		return [
			'amount'          => $amount,
			'amount_currency' => 'USD',
			'order_amount'    => $orderAmount,
			'order_currency'  => $orderCurrency,
			'rate'            => $rate
		];
	}

	/**
	 * What the invoice should be worth now, from the current order total and the
	 * rate stored when the invoice was made. Returns null when it cannot be worked out.
	 *
	 * @param array<string, mixed> $invoice stored invoice row (amount_currency, order_currency, rate)
	 */
	public static function expectedAmount(array $invoice, float $total, float $currencyValue, int $orderDecimals): ?float {
		$invoiceCurrency = (string)($invoice['amount_currency'] ?? '');
		$orderCurrency = (string)($invoice['order_currency'] ?? '');

		if (!is_finite($total) || !is_finite($currencyValue) || $currencyValue <= 0 || $total < 0) {
			return null;
		}

		$orderAmount = round($total * $currencyValue, max(0, min(8, $orderDecimals)));

		if ($invoiceCurrency !== '' && $invoiceCurrency === $orderCurrency) {
			return round($orderAmount, 2);
		}

		$rate = (float)($invoice['rate'] ?? 0);

		if ($invoiceCurrency !== 'USD' || !is_finite($rate) || $rate <= 0) {
			return null;
		}

		return round($orderAmount * $rate, 2);
	}

	/**
	 * Compares a paid invoice with what the order is worth.
	 *
	 * `requested_amount` with `amount_currency` is used when present; a USD invoice
	 * also checks `base_amount`. Without them, `base_amount` (always USD) is the
	 * only figure, which can be checked for USD invoices only: a EUR invoice is
	 * then "unverifiable" and must not be marked paid from that update.
	 *
	 * @param array<string, mixed> $payload webhook body or GET answer
	 *
	 * @return string 'match', 'mismatch' or 'unverifiable'
	 */
	public static function checkAmount(array $payload, float $expected, string $invoiceCurrency): string {
		$requested = $payload['requested_amount'] ?? null;
		$currency = $payload['amount_currency'] ?? null;
		$base = $payload['base_amount'] ?? null;

		$hasRequested = self::isNumber($requested) && is_string($currency) && ($currency === 'USD' || $currency === 'EUR');
		$hasBase = self::isNumber($base);

		if ($hasRequested) {
			if ($currency !== $invoiceCurrency || !self::within((float)$requested, $expected)) {
				return 'mismatch';
			}

			if ($invoiceCurrency === 'USD' && $hasBase && !self::within((float)$base, $expected)) {
				return 'mismatch';
			}

			return 'match';
		}

		if (!$hasBase || $invoiceCurrency !== 'USD') {
			return 'unverifiable';
		}

		return self::within((float)$base, $expected) ? 'match' : 'mismatch';
	}

	/**
	 * The amount Payvify reports, for notes: "12.50 USD", "12.50 USD (USD value
	 * 11.50)" when a USD invoice's two figures disagree, or "" when absent.
	 */
	public static function reportedAmount(array $payload, string $invoiceCurrency = ''): string {
		$requested = $payload['requested_amount'] ?? null;
		$currency = $payload['amount_currency'] ?? null;
		$base = $payload['base_amount'] ?? null;

		if (self::isNumber($requested) && is_string($currency) && ($currency === 'USD' || $currency === 'EUR')) {
			$text = self::formatMoney((float)$requested) . ' ' . $currency;

			if ($invoiceCurrency === 'USD' && self::isNumber($base) && !self::within((float)$base, (float)$requested)) {
				$text .= ' (USD value ' . self::formatMoney((float)$base) . ')';
			}

			return $text;
		}

		return self::isNumber($base) ? self::formatMoney((float)$base) . ' USD' : '';
	}

	public static function formatMoney(float $amount): string {
		return number_format($amount, 2, '.', '');
	}

	public static function formatRate(float $rate): string {
		$text = rtrim(rtrim(number_format($rate, 12, '.', ''), '0'), '.');

		return $text === '' ? '0' : $text;
	}

	public static function sameAmount(float $a, float $b): bool {
		return abs($a - $b) < 0.005;
	}

	private static function within(float $value, float $expected): bool {
		return is_finite($value) && abs($value - $expected) <= self::AMOUNT_TOLERANCE + 0.000001;
	}

	private static function isNumber(mixed $value): bool {
		if (is_int($value)) {
			return true;
		}

		if (is_float($value)) {
			return is_finite($value);
		}

		return is_string($value) && preg_match('/^-?[0-9]{1,15}(\.[0-9]{1,18})?$/', $value) === 1;
	}

	// ------------------------------------------------------------------
	// Values copied into order notes (OpenCart prints notes without escaping)
	// ------------------------------------------------------------------

	public static function cleanTxHash(mixed $value): string {
		return is_string($value) && preg_match('/^[A-Za-z0-9]{16,128}$/', $value) ? $value : '';
	}

	public static function cleanDecimal(mixed $value): string {
		if (is_int($value) || (is_float($value) && is_finite($value))) {
			$value = (string)$value;
		}

		return is_string($value) && preg_match('/^[0-9]{1,20}(\.[0-9]{1,18})?$/', $value) ? $value : '';
	}

	public static function cleanCoin(mixed $value): string {
		return is_string($value) && preg_match('/^[A-Z0-9]{2,10}$/', $value) ? $value : '';
	}

	public static function cleanNetwork(mixed $value): string {
		return is_string($value) && isset(self::NETWORK_NAMES[$value]) ? $value : '';
	}

	/** Plain one-line text with no markup, at most $max characters. */
	public static function cleanText(mixed $value, int $max = 200): string {
		if (!is_string($value)) {
			return '';
		}

		$value = strip_tags($value);
		$value = (string)preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $value);
		$value = trim((string)preg_replace('/\s+/u', ' ', $value));

		return self::truncate($value, $max);
	}

	/** Cuts at a character (not byte) boundary. */
	public static function truncate(string $value, int $max): string {
		if (function_exists('mb_substr')) {
			return mb_strlen($value, 'UTF-8') > $max ? mb_substr($value, 0, $max, 'UTF-8') : $value;
		}

		if (strlen($value) <= $max) {
			return $value;
		}

		preg_match('/^.{0,' . $max . '}/us', $value, $match);

		return $match[0] ?? substr($value, 0, $max);
	}

	/**
	 * The parts of the "payment confirmed" note, cleaned.
	 *
	 * @return array{amount: string, coin: string, network: string, tx_hash: string}
	 */
	public static function paymentParts(array $payload): array {
		$network = self::cleanNetwork($payload['network'] ?? null);

		return [
			'amount'  => self::cleanDecimal($payload['pay_amount'] ?? null),
			'coin'    => self::cleanCoin($payload['currency'] ?? null),
			'network' => $network !== '' ? self::NETWORK_NAMES[$network] : '',
			'tx_hash' => self::cleanTxHash($payload['tx_hash'] ?? null)
		];
	}

	// ------------------------------------------------------------------
	// Order state
	// ------------------------------------------------------------------

	/**
	 * Where an OpenCart order stands for Payvify.
	 *
	 * @param int[] $awaitingIds statuses that still wait for payment (0, the Payvify pending status, the store default)
	 * @param int[] $paidIds     statuses that mean the order is paid (processing, complete, the Payvify paid status)
	 *
	 * @return string 'awaiting', 'paid' or 'closed' (cancelled, refunded, failed and so on)
	 */
	public static function orderState(int $statusId, array $awaitingIds, array $paidIds): string {
		if ($statusId === 0 || in_array($statusId, $awaitingIds, true)) {
			return 'awaiting';
		}

		if (in_array($statusId, $paidIds, true)) {
			return 'paid';
		}

		return 'closed';
	}

	/**
	 * An invoice can still be paid while it is confirming (a payment was seen and
	 * waits for confirmations, whatever its expiry), or pending and more than
	 * $margin seconds before its expiry.
	 */
	public static function isOpenInvoice(array $invoice, int $now, int $margin = 0): bool {
		$status = (string)($invoice['status'] ?? '');

		if ($status === self::STATUS_CONFIRMING) {
			return true;
		}

		return $status === self::STATUS_PENDING && (int)($invoice['expires_at'] ?? 0) - $margin > $now;
	}

	/**
	 * Checks that the invoice in an answer to POST /api/v1/invoices (201 for a new
	 * invoice, 200 when Payvify hands back the open invoice of a repeated request)
	 * belongs to the order and the shop the request was for: the same order_id, and
	 * the same store_url, order_ref and platform when the answer carries metadata.
	 * Two shops that share one API key send the same order ids, so an invoice of the
	 * other shop must never be bound to an order.
	 *
	 * @param array<string, mixed> $json    the answer
	 * @param array<string, mixed> $request the request that was sent
	 *
	 * @return string '' when the invoice belongs to the order, otherwise why it does not
	 */
	public static function createdInvoiceMismatch(array $json, array $request): string {
		$sent = is_string($request['order_id'] ?? null) ? $request['order_id'] : '';
		$got = isset($json['order_id']) && (is_string($json['order_id']) || is_int($json['order_id'])) ? (string)$json['order_id'] : '';

		if ($sent === '' || $got !== $sent) {
			return $got === '' ? 'the answer names no order' : 'it is the invoice of order ' . self::cleanText($got, 128) . ', not ' . $sent;
		}

		if (is_array($json['metadata'] ?? null) && is_array($request['metadata'] ?? null)) {
			foreach (['store_url', 'order_ref', 'platform'] as $key) {
				if (!isset($json['metadata'][$key], $request['metadata'][$key]) || !is_scalar($json['metadata'][$key])) {
					continue;
				}

				if ((string)$json['metadata'][$key] !== (string)$request['metadata'][$key]) {
					return 'its ' . $key . ' is ' . self::cleanText((string)$json['metadata'][$key], 200) . ', not ' . self::cleanText((string)$request['metadata'][$key], 200);
				}
			}
		}

		return '';
	}

	// ------------------------------------------------------------------
	// API requests and answers
	// ------------------------------------------------------------------

	/**
	 * The JSON body of POST /api/v1/invoices.
	 *
	 * @param array{amount: float, amount_currency: string, order_amount: float, order_currency: string, rate: float} $amount
	 * @param array{platform_version: string, store_url: string} $context
	 *
	 * @return array<string, mixed>
	 */
	public static function createRequestBody(array $amount, int $orderId, string $storeName, string $callbackUrl, string $successUrl, string $rail, array $context): array {
		$reference = (string)$orderId;
		$storeName = self::cleanText(html_entity_decode($storeName, ENT_QUOTES, 'UTF-8'), 120);

		$metadata = [
			'platform'         => 'opencart',
			'platform_version' => self::cleanText($context['platform_version'] ?? '', 20),
			'plugin_version'   => self::VERSION,
			'order_ref'        => $reference,
			'store_url'        => self::cleanText($context['store_url'] ?? '', 200)
		];

		if ($amount['order_currency'] !== $amount['amount_currency']) {
			$metadata['order_currency'] = $amount['order_currency'];
			$metadata['order_total'] = self::formatMoney($amount['order_amount']);
			$metadata['exchange_rate'] = self::formatRate($amount['rate']);
		}

		// A new invoice that replaces one the order already has names it, so the request
		// differs from the one that created the old invoice and Payvify does not hand it back.
		$replaces = is_string($context['replaces_invoice'] ?? null) ? $context['replaces_invoice'] : '';

		if ($replaces !== '' && self::isValidInvoiceId($replaces)) {
			$metadata['replaces_invoice'] = $replaces;
		}

		$body = [
			'amount'          => round($amount['amount'], 2),
			'amount_currency' => $amount['amount_currency'],
			'order_id'        => $reference,
			'description'     => self::truncate('Order #' . $reference . ($storeName !== '' ? ' at ' . $storeName : ''), 240),
			'callback_url'    => $callbackUrl,
			'success_url'     => $successUrl,
			'metadata'        => $metadata
		];

		foreach (self::railParts($rail) as $key => $value) {
			$body[$key] = $value;
		}

		return $body;
	}

	/**
	 * The invoice in a 201 answer, or null when the answer is not usable.
	 *
	 * @return array{invoice_id: string, payment_url: string, expires_at: int}|null
	 */
	public static function parseCreatedInvoice(?array $json, int $now): ?array {
		if (!$json) {
			return null;
		}

		$invoiceId = $json['invoice_id'] ?? null;
		$paymentUrl = $json['payment_url'] ?? null;

		if (!is_string($invoiceId) || !self::isValidInvoiceId($invoiceId) || !is_string($paymentUrl) || !self::isSafeRedirectUrl($paymentUrl)) {
			return null;
		}

		$expiresAt = self::parseTime($json['expires_at'] ?? null);

		return [
			'invoice_id'  => $invoiceId,
			'payment_url' => $paymentUrl,
			'expires_at'  => $expiresAt > 0 ? $expiresAt : $now + 1800
		];
	}

	public static function parseTime(mixed $value): int {
		if (!is_string($value) || $value === '' || strlen($value) > 40 || !preg_match('/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/', $value)) {
			return 0;
		}

		try {
			return (new \DateTimeImmutable($value))->getTimestamp();
		} catch (\Exception $e) {
			return 0;
		}
	}

	/** "HTTP 400: Validation failed (amount: Expected number)" for the admin log. Never contains secrets. */
	public static function apiErrorSummary(int $status, string $body, string $transportError = ''): string {
		if ($status === 0) {
			return 'no answer' . ($transportError !== '' ? ' (' . self::cleanText($transportError, 120) . ')' : '');
		}

		$summary = 'HTTP ' . $status;
		$json = self::decodeObject($body);

		if ($json) {
			if (isset($json['code']) && is_string($json['code']) && preg_match('/^[A-Z_]{2,40}$/', $json['code'])) {
				$summary .= ' ' . $json['code'];
			}

			if (isset($json['error']) && is_string($json['error']) && $json['error'] !== '') {
				$summary .= ': ' . self::cleanText($json['error'], 200);
			}

			if (isset($json['issues']) && is_array($json['issues'])) {
				$issues = [];

				foreach ($json['issues'] as $field => $messages) {
					$text = is_array($messages) ? implode(', ', array_filter($messages, 'is_string')) : (is_string($messages) ? $messages : '');
					$issues[] = self::cleanText((string)$field, 40) . ': ' . self::cleanText($text, 120);

					if (count($issues) >= 5) {
						break;
					}
				}

				if ($issues) {
					$summary .= ' (' . implode('; ', $issues) . ')';
				}
			}
		}

		return $summary;
	}

	/**
	 * How the answer to the "Test connection" request (POST {} with the key) reads:
	 * 400 means the key was accepted (the empty body was refused), 401 the key is
	 * wrong, 403 the account is suspended, anything else Payvify was not reached.
	 */
	public static function connectionResult(int $status): string {
		if ($status === 400) {
			return 'valid';
		}

		if ($status === 401) {
			return 'invalid_key';
		}

		if ($status === 403) {
			return 'suspended';
		}

		return 'unreachable';
	}

	/**
	 * Headers for Payvify requests. The OpenCart version travels in the invoice
	 * metadata, so the User-Agent stays exactly "Payvify-OpenCart/<version>".
	 *
	 * @return string[]
	 */
	public static function requestHeaders(string $apiKey = ''): array {
		$headers = [
			'Accept: application/json',
			'User-Agent: Payvify-OpenCart/' . self::VERSION
		];

		if ($apiKey !== '') {
			$headers[] = 'Content-Type: application/json';
			$headers[] = 'X-Payvify-Key: ' . $apiKey;
		}

		return $headers;
	}

	public static function encodeJson(array $data): string {
		$json = json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);

		return is_string($json) ? $json : '{}';
	}

	/**
	 * Minimal HTTP client (cURL). Redirects are not followed, the answer is capped
	 * at 1 MB and TLS certificates are verified.
	 *
	 * @param string[] $headers
	 *
	 * @return array{status: int, body: string, error: string}
	 */
	public static function http(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 20): array {
		if (!function_exists('curl_init')) {
			return ['status' => 0, 'body' => '', 'error' => 'the PHP cURL extension is not installed'];
		}

		$handle = curl_init();

		if ($handle === false) {
			return ['status' => 0, 'body' => '', 'error' => 'cURL could not start'];
		}

		$buffer = '';

		$options = [
			CURLOPT_URL            => $url,
			CURLOPT_CUSTOMREQUEST  => $method,
			CURLOPT_RETURNTRANSFER => false,
			CURLOPT_HEADER         => false,
			CURLOPT_FOLLOWLOCATION => false,
			CURLOPT_MAXREDIRS      => 0,
			CURLOPT_CONNECTTIMEOUT => min(10, max(1, $timeout)),
			CURLOPT_TIMEOUT        => max(1, $timeout),
			CURLOPT_HTTPHEADER     => $headers,
			CURLOPT_SSL_VERIFYPEER => true,
			CURLOPT_SSL_VERIFYHOST => 2,
			CURLOPT_NOSIGNAL       => true,
			CURLOPT_WRITEFUNCTION  => static function ($curl, string $chunk) use (&$buffer): int {
				if (strlen($buffer) + strlen($chunk) > self::MAX_BODY_BYTES) {
					return 0;
				}

				$buffer .= $chunk;

				return strlen($chunk);
			}
		];

		if (defined('CURLOPT_PROTOCOLS') && defined('CURLPROTO_HTTP') && defined('CURLPROTO_HTTPS')) {
			$options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTP | CURLPROTO_HTTPS;
		}

		if ($body !== null) {
			$options[CURLOPT_POSTFIELDS] = $body;
		}

		curl_setopt_array($handle, $options);

		$ok = curl_exec($handle);
		$status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
		$error = $ok === false ? 'cURL error ' . curl_errno($handle) . ': ' . curl_error($handle) : '';

		unset($handle);

		return ['status' => $ok === false ? 0 : $status, 'body' => $buffer, 'error' => $error];
	}

	// ------------------------------------------------------------------
	// Settings
	// ------------------------------------------------------------------

	/**
	 * Validates the settings form. Values arrive HTML-escaped (OpenCart cleans
	 * every request value); text fields are stored that way, as OpenCart does.
	 * A blank API key or webhook secret keeps the saved one.
	 *
	 * @param array<string, mixed> $post         posted form values (payment_payvify_* keys)
	 * @param array<string, mixed> $saved        current settings
	 * @param int[]                $statusIds    existing order status ids
	 * @param int[]                $geoZoneIds   existing geo zone ids
	 * @param int                  $defaultStatus the store's default order status id
	 *
	 * @return array{values: array<string, string>, errors: array<string, string>}
	 */
	public static function validateSettings(array $post, array $saved, array $statusIds, array $geoZoneIds, int $defaultStatus = 1): array {
		$p = 'payment_payvify_';
		$errors = [];
		$values = [];

		$text = static function (string $key) use ($post, $p): string {
			$value = $post[$p . $key] ?? '';

			return is_string($value) ? trim($value) : '';
		};

		$values[$p . 'status'] = $text('status') === '1' ? '1' : '0';
		$values[$p . 'debug'] = $text('debug') === '1' ? '1' : '0';

		$title = $text('title');
		$titleLength = strlen(html_entity_decode($title, ENT_QUOTES, 'UTF-8'));

		if ($titleLength < 1 || $titleLength > 64) {
			$errors['title'] = 'title';
		}

		$values[$p . 'title'] = $title;

		$description = $text('description');

		if (strlen(html_entity_decode($description, ENT_QUOTES, 'UTF-8')) > 500) {
			$errors['description'] = 'description';
		}

		$values[$p . 'description'] = $description;

		foreach (['api_key', 'webhook_secret'] as $key) {
			$typed = html_entity_decode($text($key), ENT_QUOTES, 'UTF-8');
			$typed = (string)preg_replace('/\s+/', '', $typed);
			$stored = isset($saved[$p . $key]) && is_string($saved[$p . $key]) ? $saved[$p . $key] : '';

			if ($typed !== '') {
				if (!self::isValidCredential($key, $typed)) {
					$errors[$key] = $key;
				}

				$values[$p . $key] = $typed;
			} else {
				$values[$p . $key] = self::isValidCredential($key, $stored) ? $stored : '';
			}

			if ($values[$p . 'status'] === '1' && $values[$p . $key] === '' && !isset($errors[$key])) {
				$errors[$key] = $key . '_required';
			}
		}

		$url = html_entity_decode($text('url'), ENT_QUOTES, 'UTF-8');
		$normalized = $url === '' ? self::DEFAULT_URL : self::normalizeBaseUrl($url);

		if ($normalized === '') {
			$errors['url'] = 'url';
			$values[$p . 'url'] = '';
		} else {
			$values[$p . 'url'] = $normalized;
		}

		$rail = html_entity_decode($text('rail'), ENT_QUOTES, 'UTF-8');

		if (!self::isValidRail($rail)) {
			$errors['rail'] = 'rail';
			$rail = '';
		}

		$values[$p . 'rail'] = $rail;

		$pending = (int)$text('order_status_id');
		$paid = (int)$text('paid_status_id');

		if (!in_array($pending, $statusIds, true)) {
			$errors['order_status'] = 'order_status';
			$pending = $defaultStatus;
		}

		if (!in_array($paid, $statusIds, true)) {
			$errors['paid_status'] = 'paid_status';
		} elseif ($paid === $pending) {
			$errors['paid_status'] = 'paid_status_same';
		}

		$values[$p . 'order_status_id'] = (string)$pending;
		$values[$p . 'paid_status_id'] = (string)$paid;

		$geoZone = (int)$text('geo_zone_id');

		if ($geoZone !== 0 && !in_array($geoZone, $geoZoneIds, true)) {
			$errors['geo_zone'] = 'geo_zone';
			$geoZone = 0;
		}

		$values[$p . 'geo_zone_id'] = (string)$geoZone;

		$sort = $text('sort_order');

		if ($sort !== '' && !preg_match('/^[0-9]{1,4}$/', $sort)) {
			$errors['sort_order'] = 'sort_order';
			$sort = '';
		}

		$values[$p . 'sort_order'] = $sort === '' ? '0' : (string)(int)$sort;

		$token = isset($saved[$p . 'cron_token']) && is_string($saved[$p . 'cron_token']) ? $saved[$p . 'cron_token'] : '';
		$values[$p . 'cron_token'] = self::isValidToken($token) ? $token : self::newToken();

		return ['values' => $values, 'errors' => $errors];
	}
}

/*
 * MIT License
 *
 * Copyright (c) 2026 Payvify
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
