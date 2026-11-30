<?php
/**
 * Plugin Name:          Payvify for WooCommerce
 * Plugin URI:           https://payvify.io/docs/woocommerce
 * Description:          Accept crypto payments in WooCommerce. Customers pay in USDC, USDT, EURC, Bitcoin, Ethereum, Solana, Litecoin, Dogecoin, TRON, POL or BNB, straight into your own wallet through Payvify, and orders are marked paid automatically.
 * Version:              2.0.0
 * Requires at least:    6.0
 * Requires PHP:         7.4
 * Requires Plugins:     woocommerce
 * Author:               Payvify
 * Author URI:           https://payvify.io
 * License:              MIT
 * License URI:          https://opensource.org/licenses/MIT
 * Text Domain:          payvify-woocommerce
 * WC requires at least: 7.0
 * WC tested up to:      11.3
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
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * How it works, in short:
 * - At checkout the plugin creates a Payvify invoice for the order total (USD or
 *   EUR) and sends the customer to the Payvify payment page. The money goes
 *   straight to the merchant's own wallet; Payvify never holds it.
 * - Payvify calls the webhook URL of this plugin (?wc-api=wc_payvify_gateway)
 *   with a signed message when the invoice is paid. The plugin checks the
 *   signature, the timestamp, the invoice and the amount before it marks the
 *   order paid.
 * - Because a firewall can block webhooks, the plugin also asks Payvify for the
 *   invoice status when the customer returns to the store and every 10 minutes
 *   from WP-Cron, for orders created in the last 48 hours.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'PAYVIFY_WC_VERSION' ) ) {
	define( 'PAYVIFY_WC_VERSION', '2.0.0' );
}
if ( ! defined( 'PAYVIFY_WC_FILE' ) ) {
	define( 'PAYVIFY_WC_FILE', __FILE__ );
}

if ( ! class_exists( 'Payvify_WC_Rules' ) ) {

	/**
	 * Pure rules shared by checkout, the webhook and the status checks. Nothing in
	 * this class talks to WordPress, so it can be tested on its own.
	 */
	final class Payvify_WC_Rules {

		const GATEWAY_ID       = 'payvify_crypto';
		const DEFAULT_API_BASE = 'https://payvify.io';
		const COINS_ANY        = 'any';

		/** Webhook timestamps further than this from the server clock are refused. */
		const TIMESTAMP_WINDOW_SECONDS = 900;

		/** Largest webhook body read, in bytes. Real bodies are a few kilobytes. */
		const MAX_WEBHOOK_BYTES = 262144;

		/** Orders in these WooCommerce statuses are still waiting for their payment. */
		const AWAITING_STATUSES = array( 'pending', 'on-hold', 'failed' );

		/**
		 * An open invoice is reused only while it has more than this many seconds
		 * left; with less, the customer gets a new invoice with a full payment window.
		 */
		const REUSE_MARGIN_SECONDS = 120;

		/** After it expires, Payvify can still settle an invoice for about 26 hours (a late transaction). */
		const LATE_PAYMENT_GRACE_SECONDS = 93600;

		/**
		 * Every mainnet network and coin pair Payvify accepts.
		 *
		 * @return array<string,string>
		 */
		public static function rails() {
			return array(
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
			);
		}

		/**
		 * Choices for the "Coins offered" setting: the customer-choice default first.
		 *
		 * @return array<string,string>
		 */
		public static function coin_options() {
			return array_merge(
				array( self::COINS_ANY => 'Customer chooses on the Payvify payment page (every coin enabled on your store)' ),
				self::rails()
			);
		}

		/**
		 * Network names as Payvify shows them.
		 *
		 * @return array<string,string>
		 */
		public static function network_names() {
			return array(
				'base'     => 'Base',
				'polygon'  => 'Polygon',
				'arbitrum' => 'Arbitrum One',
				'bsc'      => 'BNB Smart Chain',
				'solana'   => 'Solana',
				'bitcoin'  => 'Bitcoin',
				'litecoin' => 'Litecoin',
				'dogecoin' => 'Dogecoin',
				'tron'     => 'TRON',
			);
		}

		/**
		 * Display name of a network key, or the key itself when it is unknown.
		 *
		 * @param string $network Network key.
		 * @return string
		 */
		public static function network_name( $network ) {
			$names = self::network_names();
			return isset( $names[ $network ] ) ? $names[ $network ] : (string) $network;
		}

		/**
		 * Splits the "Coins offered" value into the network and currency to send.
		 * Returns null for the customer-choice default and for anything unknown.
		 *
		 * @param mixed $value Setting value, e.g. "base:USDC".
		 * @return array{network:string,currency:string}|null
		 */
		public static function parse_coins( $value ) {
			if ( ! is_string( $value ) ) {
				return null;
			}
			$value = trim( $value );
			if ( self::COINS_ANY === $value || ! array_key_exists( $value, self::rails() ) ) {
				return null;
			}
			$parts = explode( ':', $value, 2 );
			return array(
				'network'  => $parts[0],
				'currency' => $parts[1],
			);
		}

		/**
		 * Normalises a "Coins offered" value: a known pair or the customer-choice default.
		 *
		 * @param mixed $value Raw value.
		 * @return string
		 */
		public static function sanitize_coins( $value ) {
			$value = is_string( $value ) ? trim( $value ) : '';
			return array_key_exists( $value, self::rails() ) ? $value : self::COINS_ANY;
		}

		/**
		 * @param mixed $key Candidate API key.
		 * @return bool
		 */
		public static function is_valid_api_key( $key ) {
			return is_string( $key ) && 1 === preg_match( '/^pvf_live_[a-f0-9]{48}$/', $key );
		}

		/**
		 * @param mixed $secret Candidate webhook secret.
		 * @return bool
		 */
		public static function is_valid_webhook_secret( $secret ) {
			return is_string( $secret ) && 1 === preg_match( '/^whsec_[a-f0-9]{48}$/', $secret );
		}

		/**
		 * Hosts allowed over plain http, for testing against a local copy of the API.
		 *
		 * @param string $host Lowercase host name.
		 * @return bool
		 */
		public static function is_local_test_host( $host ) {
			return in_array( $host, array( 'localhost', '127.0.0.1', '[::1]', 'host.docker.internal' ), true );
		}

		/**
		 * Normalises the Payvify URL setting. Returns the default for an empty value,
		 * the cleaned URL when it is acceptable, and "" when it must be refused (not
		 * https, credentials, query string, fragment). Plain http is accepted only for
		 * localhost and host.docker.internal.
		 *
		 * @param mixed $url Raw setting value.
		 * @return string
		 */
		public static function normalize_api_base( $url ) {
			$url = is_string( $url ) ? trim( $url ) : '';
			if ( '' === $url ) {
				return self::DEFAULT_API_BASE;
			}
			$url   = rtrim( $url, '/' );
			$parts = parse_url( $url ); // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url -- pure helper, no WordPress needed.
			if ( ! is_array( $parts ) || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
				return '';
			}
			if ( isset( $parts['user'] ) || isset( $parts['pass'] ) || isset( $parts['query'] ) || isset( $parts['fragment'] ) ) {
				return '';
			}
			$scheme = strtolower( $parts['scheme'] );
			$host   = strtolower( $parts['host'] );
			if ( 'https' !== $scheme && ! ( 'http' === $scheme && self::is_local_test_host( $host ) ) ) {
				return '';
			}
			if ( ! preg_match( '/^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)$/', $host ) ) {
				return '';
			}
			$port = isset( $parts['port'] ) ? ':' . (int) $parts['port'] : '';
			$path = isset( $parts['path'] ) ? rtrim( $parts['path'], '/' ) : '';
			if ( '' !== $path && ! preg_match( '#^(/[A-Za-z0-9._~-]+)+$#', $path ) ) {
				return '';
			}
			return $scheme . '://' . $host . $port . $path;
		}

		/**
		 * True when answers from this base URL may change an order: https, or a local
		 * test host.
		 *
		 * @param string $base Normalised base URL.
		 * @return bool
		 */
		public static function is_trusted_api_base( $base ) {
			return is_string( $base ) && '' !== $base && self::normalize_api_base( $base ) === $base;
		}

		/**
		 * @param mixed $currency ISO 4217 code.
		 * @return bool
		 */
		public static function is_supported_currency( $currency ) {
			return in_array( strtoupper( (string) $currency ), array( 'USD', 'EUR' ), true );
		}

		/**
		 * Constant-time check of the X-Payvify-Signature header against the raw body.
		 *
		 * @param string $raw_body Raw request body, exactly as received.
		 * @param string $header   Header value, "sha256=<hex>".
		 * @param string $secret   The full whsec_ webhook secret.
		 * @return bool
		 */
		public static function signature_matches( $raw_body, $header, $secret ) {
			if ( ! is_string( $raw_body ) || '' === $raw_body || ! is_string( $header ) || '' === trim( $header ) ) {
				return false;
			}
			if ( ! is_string( $secret ) || '' === $secret ) {
				return false;
			}
			$expected = 'sha256=' . hash_hmac( 'sha256', $raw_body, $secret );
			return hash_equals( $expected, strtolower( trim( $header ) ) );
		}

		/**
		 * Parses a webhook timestamp (ISO 8601, or Unix seconds or milliseconds).
		 *
		 * @param mixed $value Raw value.
		 * @return int|null Unix seconds, or null when unreadable.
		 */
		public static function parse_timestamp( $value ) {
			if ( is_int( $value ) || is_float( $value ) || ( is_string( $value ) && ctype_digit( $value ) ) ) {
				$number = (float) $value;
				if ( $number > 100000000000 ) {
					$number = $number / 1000;
				}
				return $number > 0 ? (int) $number : null;
			}
			if ( ! is_string( $value ) || '' === trim( $value ) || strlen( $value ) > 64 ) {
				return null;
			}
			$time = strtotime( trim( $value ) );
			return false === $time ? null : $time;
		}

		/**
		 * True when the timestamp is present and within 15 minutes of now.
		 *
		 * @param mixed $value Raw timestamp from the signed body.
		 * @param int   $now   Current Unix time.
		 * @return bool
		 */
		public static function timestamp_is_fresh( $value, $now ) {
			$time = self::parse_timestamp( $value );
			return null !== $time && abs( (int) $now - $time ) <= self::TIMESTAMP_WINDOW_SECONDS;
		}

		/**
		 * Keeps only well-formed fields of an invoice from a webhook body or from
		 * GET /api/v1/invoices/{id}.
		 *
		 * @param mixed $data Decoded JSON.
		 * @return array<string,mixed>
		 */
		public static function normalize_invoice( $data ) {
			$data = is_array( $data ) ? $data : array();
			$str  = function ( $key, $max ) use ( $data ) {
				if ( ! isset( $data[ $key ] ) || ! is_scalar( $data[ $key ] ) || is_bool( $data[ $key ] ) ) {
					return '';
				}
				return substr( trim( (string) $data[ $key ] ), 0, $max );
			};
			$num  = function ( $key ) use ( $data ) {
				if ( ! isset( $data[ $key ] ) || is_bool( $data[ $key ] ) || ! is_numeric( $data[ $key ] ) ) {
					return null;
				}
				$value = (float) $data[ $key ];
				return is_finite( $value ) ? $value : null;
			};

			$invoice_id      = $str( 'invoice_id', 80 );
			$status          = strtolower( $str( 'status', 20 ) );
			$amount_currency = strtoupper( $str( 'amount_currency', 3 ) );
			$pay_amount      = $str( 'pay_amount', 40 );
			$currency        = strtoupper( $str( 'currency', 10 ) );
			$network         = strtolower( $str( 'network', 20 ) );
			$tx_hash         = $str( 'tx_hash', 128 );

			return array(
				'invoice_id'       => preg_match( '/^inv_[A-Za-z0-9_]{1,64}$/', $invoice_id ) ? $invoice_id : '',
				'order_id'         => $str( 'order_id', 128 ),
				'status'           => preg_match( '/^[a-z_]{1,20}$/', $status ) ? $status : '',
				'base_amount'      => $num( 'base_amount' ),
				'amount_currency'  => self::is_supported_currency( $amount_currency ) ? $amount_currency : '',
				'requested_amount' => $num( 'requested_amount' ),
				'pay_amount'       => preg_match( '/^[0-9]+(\.[0-9]+)?$/', $pay_amount ) ? $pay_amount : '',
				'currency'         => preg_match( '/^[A-Z0-9]{2,10}$/', $currency ) ? $currency : '',
				'network'          => preg_match( '/^[a-z_]{2,20}$/', $network ) ? $network : '',
				'tx_hash'          => preg_match( '/^[A-Za-z0-9]{8,128}$/', $tx_hash ) ? $tx_hash : '',
				'expires_at'       => $str( 'expires_at', 40 ),
			);
		}

		/**
		 * Formats cents as "12.34".
		 *
		 * @param int $cents Amount in cents.
		 * @return string
		 */
		public static function format_cents( $cents ) {
			$cents = (int) $cents;
			$sign  = $cents < 0 ? '-' : '';
			$cents = abs( $cents );
			return $sign . intdiv( $cents, 100 ) . '.' . str_pad( (string) ( $cents % 100 ), 2, '0', STR_PAD_LEFT );
		}

		/**
		 * Checks that a paid invoice covers the order. Uses requested_amount with
		 * amount_currency when Payvify sends them, else base_amount in USD, against
		 * the order total in the currency the invoice was made in, with a tolerance
		 * of 0.01.
		 *
		 * @param array  $invoice          Normalised invoice.
		 * @param float  $order_total      Order total.
		 * @param string $order_currency   Order currency.
		 * @param string $invoice_currency Currency the invoice was created in.
		 * @return array{ok:bool,invoice:string,order:string}
		 */
		public static function amount_check( array $invoice, $order_total, $order_currency, $invoice_currency ) {
			$order_currency   = strtoupper( (string) $order_currency );
			$invoice_currency = strtoupper( '' !== (string) $invoice_currency ? (string) $invoice_currency : 'USD' );
			$order_cents      = (int) round( (float) $order_total * 100 );

			if ( null !== $invoice['requested_amount'] && '' !== $invoice['amount_currency'] ) {
				$paid_currency = $invoice['amount_currency'];
				$paid_cents    = (int) round( $invoice['requested_amount'] * 100 );
			} elseif ( null !== $invoice['base_amount'] ) {
				$paid_currency = 'USD';
				$paid_cents    = (int) round( $invoice['base_amount'] * 100 );
			} else {
				return array(
					'ok'      => false,
					'invoice' => 'an unknown amount',
					'order'   => self::format_cents( $order_cents ) . ' ' . $order_currency,
				);
			}

			$ok = $paid_currency === $invoice_currency
				&& $order_currency === $invoice_currency
				&& abs( $paid_cents - $order_cents ) <= 1;

			// For a USD invoice base_amount is the same figure, so it must agree too.
			if ( $ok && 'USD' === $paid_currency && null !== $invoice['base_amount'] ) {
				$base_cents = (int) round( $invoice['base_amount'] * 100 );
				if ( abs( $base_cents - $order_cents ) > 1 ) {
					$ok         = false;
					$paid_cents = $base_cents;
				}
			}

			return array(
				'ok'      => $ok,
				'invoice' => self::format_cents( $paid_cents ) . ' ' . $paid_currency,
				'order'   => self::format_cents( $order_cents ) . ' ' . $order_currency,
			);
		}

		/**
		 * True when a stored invoice can still be paid, so it must be reused instead
		 * of creating a second one: confirming (a payment is on its way), or pending
		 * with more than $margin seconds before it expires.
		 *
		 * @param string   $status     Invoice status.
		 * @param int|null $expires_at Unix expiry time, null when unknown.
		 * @param int      $now        Current Unix time.
		 * @param int      $margin     Seconds the customer needs to pay.
		 * @return bool
		 */
		public static function is_open_invoice( $status, $expires_at, $now, $margin = self::REUSE_MARGIN_SECONDS ) {
			if ( 'confirming' === $status ) {
				return true;
			}
			return 'pending' === $status && null !== $expires_at && $expires_at - $margin > $now;
		}

		/**
		 * Checks that the invoice in an answer to POST /api/v1/invoices (201 for a
		 * new invoice, 200 when Payvify hands back the open invoice of a repeated
		 * request) belongs to the order and the shop the request was for: the same
		 * order_id, and the same store_url, order_ref and platform when the answer
		 * carries metadata. Two shops that share one API key send the same order
		 * numbers, so an invoice of the other shop must never be bound to an order.
		 *
		 * @param array $body    Decoded answer.
		 * @param array $payload The request that was sent.
		 * @return string "" when the invoice belongs to the order, else the reason.
		 */
		public static function created_invoice_mismatch( array $body, array $payload ) {
			$sent = isset( $payload['order_id'] ) ? (string) $payload['order_id'] : '';
			$got  = isset( $body['order_id'] ) && is_scalar( $body['order_id'] ) && ! is_bool( $body['order_id'] ) ? (string) $body['order_id'] : '';
			if ( '' === $sent || $got !== $sent ) {
				return '' === $got ? 'the answer names no order' : 'it is the invoice of order ' . substr( $got, 0, 128 ) . ', not ' . $sent;
			}
			if ( isset( $body['metadata'] ) && is_array( $body['metadata'] ) && isset( $payload['metadata'] ) && is_array( $payload['metadata'] ) ) {
				foreach ( array( 'store_url', 'order_ref', 'platform' ) as $key ) {
					if ( ! isset( $body['metadata'][ $key ], $payload['metadata'][ $key ] ) || ! is_scalar( $body['metadata'][ $key ] ) ) {
						continue;
					}
					if ( (string) $body['metadata'][ $key ] !== (string) $payload['metadata'][ $key ] ) {
						return 'its ' . $key . ' is ' . substr( (string) $body['metadata'][ $key ], 0, 200 ) . ', not ' . substr( (string) $payload['metadata'][ $key ], 0, 200 );
					}
				}
			}
			return '';
		}

		/**
		 * True while an unpaid order must not be cancelled by WooCommerce's
		 * hold-stock timer: its invoice is confirming (a payment is on its way), or
		 * pending and not yet expired, so the customer can still pay it.
		 *
		 * @param string   $status     Last known invoice status ("" when unknown).
		 * @param int|null $expires_at Unix expiry time, null when unknown.
		 * @param int      $now        Current Unix time.
		 * @return bool
		 */
		public static function invoice_holds_order( $status, $expires_at, $now ) {
			if ( 'confirming' === $status ) {
				return true;
			}
			return in_array( $status, array( '', 'pending' ), true ) && null !== $expires_at && $expires_at > $now;
		}

		/**
		 * Block explorer link for a transaction, matching the links Payvify shows.
		 *
		 * @param string $network Network key.
		 * @param string $tx_hash Transaction hash.
		 * @return string
		 */
		public static function explorer_tx_url( $network, $tx_hash ) {
			$bases = array(
				'base'     => 'https://basescan.org/tx/',
				'polygon'  => 'https://polygonscan.com/tx/',
				'arbitrum' => 'https://arbiscan.io/tx/',
				'bsc'      => 'https://bscscan.com/tx/',
				'solana'   => 'https://solscan.io/tx/',
				'bitcoin'  => 'https://mempool.space/tx/',
				'litecoin' => 'https://litecoinspace.org/tx/',
				'dogecoin' => 'https://dogechain.com/tx/',
				'tron'     => 'https://tronscan.org/#/transaction/',
			);
			if ( ! isset( $bases[ $network ] ) || ! preg_match( '/^[A-Za-z0-9]{8,128}$/', (string) $tx_hash ) ) {
				return '';
			}
			return $bases[ $network ] . $tx_hash;
		}

		/**
		 * "Order #<ref> at <store>", at most 240 characters.
		 *
		 * @param string $order_ref  Order number shown to the customer.
		 * @param string $store_name Store name.
		 * @return string
		 */
		public static function invoice_description( $order_ref, $store_name ) {
			$text = sprintf( 'Order #%s at %s', $order_ref, '' !== trim( (string) $store_name ) ? trim( (string) $store_name ) : 'our store' );
			return function_exists( 'mb_substr' ) ? mb_substr( $text, 0, 240 ) : substr( $text, 0, 240 );
		}

		/**
		 * Removes anything shaped like an API key or webhook secret from log text.
		 *
		 * @param string $text Text to log.
		 * @return string
		 */
		public static function redact( $text ) {
			return (string) preg_replace( '/(pvf_live_|whsec_)[A-Za-z0-9]+/', '$1[redacted]', (string) $text );
		}
	}
}

if ( ! class_exists( 'Payvify_WC_Api' ) ) {

	/**
	 * Minimal client for the Payvify API (through the WordPress HTTP API).
	 */
	final class Payvify_WC_Api {

		/** @var string */
		private $base;

		/** @var string */
		private $key;

		/**
		 * @param string $base Normalised Payvify URL.
		 * @param string $key  API key (only sent to POST /api/v1/invoices).
		 */
		public function __construct( $base, $key = '' ) {
			$this->base = (string) $base;
			$this->key  = (string) $key;
		}

		/**
		 * POST /api/v1/invoices.
		 *
		 * @param array $payload Invoice fields.
		 * @param int   $timeout Seconds.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		public function create_invoice( array $payload, $timeout = 20 ) {
			return $this->request( 'POST', '/api/v1/invoices', $payload, $timeout, true );
		}

		/**
		 * GET /api/v1/invoices/{id} (no authentication).
		 *
		 * @param string $invoice_id Invoice id.
		 * @param int    $timeout    Seconds.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		public function get_invoice( $invoice_id, $timeout = 10 ) {
			return $this->request( 'GET', '/api/v1/invoices/' . rawurlencode( (string) $invoice_id ), null, $timeout, false );
		}

		/**
		 * POSTs an empty invoice with the key: 400 means the key works.
		 *
		 * @param int $timeout Seconds.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		public function test_connection( $timeout = 15 ) {
			return $this->request( 'POST', '/api/v1/invoices', new stdClass(), $timeout, true );
		}

		/**
		 * @param string            $method  HTTP method.
		 * @param string            $path    Path on the Payvify URL.
		 * @param array|object|null $body    JSON body.
		 * @param int               $timeout Seconds.
		 * @param bool              $auth    Send the API key.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		private function request( $method, $path, $body, $timeout, $auth ) {
			$args = array(
				'method'      => $method,
				'timeout'     => $timeout,
				'redirection' => 0,
				'user-agent'  => 'Payvify-WooCommerce/' . PAYVIFY_WC_VERSION,
				'headers'     => array( 'Accept' => 'application/json' ),
			);
			if ( $auth ) {
				$args['headers']['X-Payvify-Key'] = $this->key;
			}
			if ( null !== $body ) {
				$args['headers']['Content-Type'] = 'application/json';
				$args['body']                    = wp_json_encode( $body );
			}

			$response = wp_remote_request( $this->base . $path, $args );
			if ( is_wp_error( $response ) ) {
				return array(
					'ok'     => false,
					'status' => 0,
					'body'   => null,
					'error'  => substr( (string) $response->get_error_message(), 0, 300 ),
				);
			}

			$status  = (int) wp_remote_retrieve_response_code( $response );
			$decoded = json_decode( (string) wp_remote_retrieve_body( $response ), true );
			$error   = '';
			if ( is_array( $decoded ) && isset( $decoded['error'] ) && is_scalar( $decoded['error'] ) ) {
				$error = substr( (string) $decoded['error'], 0, 300 );
				if ( isset( $decoded['issues'] ) && is_array( $decoded['issues'] ) ) {
					$error .= ' ' . substr( (string) wp_json_encode( $decoded['issues'] ), 0, 300 );
				}
			}

			return array(
				'ok'     => $status >= 200 && $status < 300 && is_array( $decoded ),
				'status' => $status,
				'body'   => is_array( $decoded ) ? $decoded : null,
				'error'  => $error,
			);
		}
	}
}

if ( ! class_exists( 'Payvify_WC_Plugin' ) ) {

	/**
	 * Wires the gateway into WordPress and WooCommerce.
	 */
	final class Payvify_WC_Plugin {

		const CRON_HOOK      = 'payvify_wc_poll_invoices';
		const CRON_INTERVAL  = 'payvify_wc_ten_minutes';
		const VERSION_OPTION = 'payvify_wc_version';
		const AJAX_ACTION    = 'payvify_wc_test_connection';
		const WEBHOOK_API    = 'wc_payvify_gateway';

		/** Orders checked per cron run. */
		const POLL_BATCH = 20;

		/** Only orders created this recently are checked. */
		const POLL_WINDOW_SECONDS = 172800;

		/** A cron run stops starting new checks after this many seconds. */
		const POLL_TIME_BUDGET = 25;

		/**
		 * Status checks made in one run of WooCommerce's unpaid-order cleanup, right
		 * before an order would be cancelled. Orders beyond this are cancelled
		 * without one; a payment that arrives later still completes them.
		 */
		const CANCEL_CHECK_BUDGET = 5;

		/** @var int Status checks made by the unpaid-order cleanup in this request. */
		private static $cancel_checks = 0;

		/**
		 * Registers every hook. Called once when the file loads.
		 */
		public static function boot() {
			add_action( 'before_woocommerce_init', array( __CLASS__, 'declare_compatibility' ) );
			add_action( 'plugins_loaded', array( __CLASS__, 'on_plugins_loaded' ), 11 );
			add_action( 'woocommerce_blocks_loaded', array( __CLASS__, 'register_blocks_support' ) );
			add_filter( 'cron_schedules', array( __CLASS__, 'cron_schedules' ) ); // phpcs:ignore WordPress.WP.CronInterval.CronSchedulesInterval -- 10 minutes is intended.
			add_action( self::CRON_HOOK, array( __CLASS__, 'run_poll' ) );
			add_action( 'init', array( __CLASS__, 'on_init' ) );
			add_filter( 'plugin_action_links_' . plugin_basename( PAYVIFY_WC_FILE ), array( __CLASS__, 'plugin_action_links' ) );
			register_activation_hook( PAYVIFY_WC_FILE, array( __CLASS__, 'activate' ) );
			register_deactivation_hook( PAYVIFY_WC_FILE, array( __CLASS__, 'deactivate' ) );
		}

		/**
		 * Declares support for High-Performance Order Storage and the Cart and
		 * Checkout blocks.
		 */
		public static function declare_compatibility() {
			if ( class_exists( '\Automattic\WooCommerce\Utilities\FeaturesUtil' ) ) {
				\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', PAYVIFY_WC_FILE, true );
				\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', PAYVIFY_WC_FILE, true );
			}
		}

		/**
		 * Defines the gateway once WooCommerce is loaded.
		 */
		public static function on_plugins_loaded() {
			if ( ! class_exists( 'WC_Payment_Gateway' ) ) {
				add_action( 'admin_notices', array( __CLASS__, 'notice_woocommerce_missing' ) );
				return;
			}
			payvify_wc_define_gateway();

			add_filter( 'woocommerce_payment_gateways', array( __CLASS__, 'add_gateway' ) );
			add_action( 'woocommerce_api_' . self::WEBHOOK_API, array( __CLASS__, 'handle_webhook' ) );
			add_action( 'template_redirect', array( __CLASS__, 'check_on_return' ), 5 );
			add_action( 'woocommerce_thankyou_' . Payvify_WC_Rules::GATEWAY_ID, array( __CLASS__, 'thankyou_message' ) );
			add_action( 'woocommerce_admin_order_data_after_order_details', array( __CLASS__, 'admin_order_details' ) );
			add_action( 'wp_ajax_' . self::AJAX_ACTION, array( __CLASS__, 'ajax_test_connection' ) );
			add_action( 'admin_notices', array( __CLASS__, 'admin_notices' ) );
			// Late, so a decision of another plugin to keep an order is respected.
			add_filter( 'woocommerce_cancel_unpaid_order', array( __CLASS__, 'filter_cancel_unpaid_order' ), 20, 2 );
		}

		/**
		 * WooCommerce's hold-stock timer cancels "pending" checkout orders that were
		 * not changed for the hold duration (60 minutes by default). A Payvify order
		 * stays pending while its invoice can be paid, and a Bitcoin payment can
		 * take longer than that to confirm, so such an order is kept: while the
		 * invoice is pending and not expired, or confirming. Right before an order
		 * would be cancelled, Payvify is asked once more, in case a payment arrived
		 * without a webhook. An order cancelled here is marked, so a payment that
		 * still arrives later completes it again (see apply_paid()).
		 *
		 * @param bool     $cancel Whether WooCommerce is about to cancel the order.
		 * @param WC_Order $order  The unpaid order.
		 * @return bool
		 */
		public static function filter_cancel_unpaid_order( $cancel, $order ) {
			if ( ! $cancel || ! $order instanceof WC_Order || Payvify_WC_Rules::GATEWAY_ID !== $order->get_payment_method() ) {
				return $cancel;
			}
			if ( '' === (string) $order->get_meta( '_payvify_invoice_id' ) ) {
				// The payment never started: nothing can arrive for this order.
				return $cancel;
			}
			if ( self::order_is_held( $order ) ) {
				self::log( 'Order ' . $order->get_id() . ': kept from the unpaid-order cleanup while its Payvify invoice can still be paid.' );
				return false;
			}
			$gateway = self::gateway();
			if ( $gateway && self::$cancel_checks < self::CANCEL_CHECK_BUDGET && Payvify_WC_Rules::is_trusted_api_base( $gateway->api_base_url ) ) {
				++self::$cancel_checks;
				$gateway->check_order( $order, 'cleanup', 5 );
				$fresh = wc_get_order( $order->get_id() );
				if ( ! $fresh instanceof WC_Order || ! $fresh->has_status( 'pending' ) || self::order_is_held( $fresh ) ) {
					return false;
				}
			}
			// Saved by WooCommerce together with the cancellation.
			$order->update_meta_data( '_payvify_auto_cancelled', time() );
			return true;
		}

		/**
		 * The order's invoice can still be paid, or a payment needs the merchant's review.
		 *
		 * @param WC_Order $order Order.
		 * @return bool
		 */
		private static function order_is_held( $order ) {
			$expires = strtotime( (string) $order->get_meta( '_payvify_expires_at' ) );
			if ( Payvify_WC_Rules::invoice_holds_order( (string) $order->get_meta( '_payvify_invoice_status' ), false === $expires ? null : $expires, time() ) ) {
				return true;
			}
			// A payment with another amount was noted for review: the merchant decides.
			$notes = $order->get_meta( '_payvify_notes_done' );
			foreach ( is_array( $notes ) ? $notes : array() as $key ) {
				if ( is_string( $key ) && 0 === strpos( $key, 'amount:' ) ) {
					return true;
				}
			}
			return false;
		}

		/**
		 * True for an order WooCommerce cancelled automatically because it was
		 * unpaid when the stock hold ran out (not cancelled by a person).
		 *
		 * @param WC_Order $order Order.
		 * @return bool
		 */
		public static function was_cancelled_automatically( $order ) {
			return $order instanceof WC_Order && $order->has_status( 'cancelled' ) && '' !== (string) $order->get_meta( '_payvify_auto_cancelled' );
		}

		/**
		 * @param array $methods Gateway class names.
		 * @return array
		 */
		public static function add_gateway( $methods ) {
			$methods[] = 'WC_Gateway_Payvify';
			return $methods;
		}

		/**
		 * The gateway instance WooCommerce created, or null.
		 *
		 * @return WC_Gateway_Payvify|null
		 */
		public static function gateway() {
			if ( ! function_exists( 'WC' ) || ! class_exists( 'WC_Gateway_Payvify' ) ) {
				return null;
			}
			$wc = WC();
			if ( ! $wc || ! method_exists( $wc, 'payment_gateways' ) ) {
				return null;
			}
			$registry = $wc->payment_gateways();
			$gateways = $registry ? $registry->payment_gateways() : array();
			$gateway  = isset( $gateways[ Payvify_WC_Rules::GATEWAY_ID ] ) ? $gateways[ Payvify_WC_Rules::GATEWAY_ID ] : null;
			return $gateway instanceof WC_Gateway_Payvify ? $gateway : null;
		}

		/**
		 * Writes to WooCommerce > Status > Logs (source "payvify"). Debug lines only
		 * when "Debug log" is on; errors always. Keys and secrets are never written.
		 *
		 * @param string $message Text.
		 * @param string $level   PSR-3 level.
		 */
		public static function log( $message, $level = 'debug' ) {
			if ( ! function_exists( 'wc_get_logger' ) ) {
				return;
			}
			if ( 'error' !== $level && 'warning' !== $level ) {
				$gateway = self::gateway();
				if ( ! $gateway || ! $gateway->debug ) {
					return;
				}
			}
			wc_get_logger()->log( $level, Payvify_WC_Rules::redact( $message ), array( 'source' => 'payvify' ) );
		}

		/**
		 * Takes a short lock in the options table (atomic INSERT IGNORE), so a
		 * webhook, a status check and a cron run cannot mark one order paid twice.
		 *
		 * @param string $name Lock name.
		 * @param int    $ttl  Seconds after which a stale lock may be taken over.
		 * @return bool
		 */
		public static function acquire_lock( $name, $ttl = 30 ) {
			global $wpdb;
			if ( ! isset( $wpdb ) || ! is_object( $wpdb ) ) {
				return true;
			}
			$option = 'payvify_wc_lock_' . $name;
			$now    = time();
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- an atomic lock needs a direct, uncached query.
			$inserted = $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $option, (string) ( $now + $ttl ) ) );
			if ( $inserted ) {
				return true;
			}
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$current = $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $option ) );
			if ( null !== $current && (int) $current < $now ) {
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery
				$taken = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->options} SET option_value = %s WHERE option_name = %s AND option_value = %s", (string) ( $now + $ttl ), $option, $current ) );
				return (bool) $taken;
			}
			return false;
		}

		/**
		 * @param string $name Lock name.
		 */
		public static function release_lock( $name ) {
			global $wpdb;
			if ( isset( $wpdb ) && is_object( $wpdb ) ) {
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery
				$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s", 'payvify_wc_lock_' . $name ) );
			}
		}

		/**
		 * @param array $schedules WP-Cron schedules.
		 * @return array
		 */
		public static function cron_schedules( $schedules ) {
			if ( ! isset( $schedules[ self::CRON_INTERVAL ] ) ) {
				$schedules[ self::CRON_INTERVAL ] = array(
					'interval' => 600,
					'display'  => 'Every 10 minutes (Payvify)',
				);
			}
			return $schedules;
		}

		/**
		 * Schedules the status check if it is missing.
		 */
		public static function ensure_cron() {
			if ( function_exists( 'wp_next_scheduled' ) && ! wp_next_scheduled( self::CRON_HOOK ) ) {
				wp_schedule_event( time() + 120, self::CRON_INTERVAL, self::CRON_HOOK );
			}
		}

		/**
		 * Activation: schedule the status check and remember the version.
		 */
		public static function activate() {
			self::ensure_cron();
			// Autoloaded: on_init() reads it on every request.
			update_option( self::VERSION_OPTION, PAYVIFY_WC_VERSION, true );
		}

		/**
		 * Deactivation: stop the status check. Settings and order data are kept.
		 */
		public static function deactivate() {
			if ( function_exists( 'wp_clear_scheduled_hook' ) ) {
				wp_clear_scheduled_hook( self::CRON_HOOK );
			}
		}

		/**
		 * Self-heals the cron event and upgrades settings saved by version 1.x.
		 */
		public static function on_init() {
			self::ensure_cron();
			if ( get_option( self::VERSION_OPTION ) !== PAYVIFY_WC_VERSION ) {
				self::upgrade();
				update_option( self::VERSION_OPTION, PAYVIFY_WC_VERSION, true );
			}
		}

		/**
		 * Version 1.x saved checkout texts that named only four coins. When the
		 * merchant never changed them, replace them with the 2.0 defaults. Every
		 * other setting (gateway id, keys, URL) carries over unchanged.
		 */
		public static function upgrade() {
			$option   = 'woocommerce_' . Payvify_WC_Rules::GATEWAY_ID . '_settings';
			$settings = get_option( $option, array() );
			if ( ! is_array( $settings ) || empty( $settings ) ) {
				return;
			}
			$old_titles       = array(
				'Crypto & Stablecoins (USDC, USDT, SOL, BTC)',
				'Pay with Crypto (USDC, USDT, SOL, BTC)',
			);
			$old_descriptions = array(
				'Instant non-custodial checkout across Base, Solana, Bitcoin, Polygon, Arbitrum, or BNB Smart Chain.',
				'Pay securely with USDC, USDT, SOL, or BTC across Base, Solana, Bitcoin, Polygon, Arbitrum, or BNB Chain. Zero signup required.',
			);
			$changed = false;
			if ( isset( $settings['title'] ) && in_array( $settings['title'], $old_titles, true ) ) {
				$settings['title'] = WC_Gateway_Payvify_Defaults::TITLE;
				$changed           = true;
			}
			if ( isset( $settings['description'] ) && in_array( $settings['description'], $old_descriptions, true ) ) {
				$settings['description'] = WC_Gateway_Payvify_Defaults::DESCRIPTION;
				$changed                 = true;
			}
			if ( ! isset( $settings['coins'] ) ) {
				$settings['coins'] = Payvify_WC_Rules::COINS_ANY;
				$changed           = true;
			}
			if ( $changed ) {
				update_option( $option, $settings );
			}
		}

		/**
		 * "Settings" link on the Plugins screen.
		 *
		 * @param array $links Action links.
		 * @return array
		 */
		public static function plugin_action_links( $links ) {
			$settings = '<a href="' . esc_url( admin_url( 'admin.php?page=wc-settings&tab=checkout&section=' . Payvify_WC_Rules::GATEWAY_ID ) ) . '">' . esc_html__( 'Settings', 'payvify-woocommerce' ) . '</a>';
			array_unshift( $links, $settings );
			return $links;
		}

		/**
		 * Shown when WooCommerce is not active.
		 */
		public static function notice_woocommerce_missing() {
			if ( ! current_user_can( 'activate_plugins' ) ) {
				return;
			}
			echo '<div class="notice notice-error"><p>' . esc_html__( 'Payvify for WooCommerce needs the WooCommerce plugin. Install and activate WooCommerce, then open WooCommerce > Settings > Payments > Payvify.', 'payvify-woocommerce' ) . '</p></div>';
		}

		/**
		 * Warns shop managers when the gateway is enabled but cannot be offered.
		 */
		public static function admin_notices() {
			if ( ! current_user_can( 'manage_woocommerce' ) ) {
				return;
			}
			$gateway = self::gateway();
			if ( ! $gateway || 'yes' !== $gateway->enabled ) {
				return;
			}
			$settings_url = admin_url( 'admin.php?page=wc-settings&tab=checkout&section=' . Payvify_WC_Rules::GATEWAY_ID );
			$currency     = function_exists( 'get_woocommerce_currency' ) ? get_woocommerce_currency() : '';
			if ( ! Payvify_WC_Rules::is_supported_currency( $currency ) ) {
				echo '<div class="notice notice-warning"><p>' . esc_html(
					sprintf(
						/* translators: %s: store currency code */
						__( 'Payvify is hidden at checkout because your store currency is %s. Payvify accepts prices in US dollars (USD) or euros (EUR). Change the currency under WooCommerce > Settings > General, or turn Payvify off.', 'payvify-woocommerce' ),
						$currency
					)
				) . '</p></div>';
			}
			if ( ! $gateway->is_configured() ) {
				echo '<div class="notice notice-warning"><p>' . esc_html__( 'Payvify is enabled but cannot take payments yet: add your API key and webhook secret from Dashboard > Developers on payvify.io.', 'payvify-woocommerce' ) . ' <a href="' . esc_url( $settings_url ) . '">' . esc_html__( 'Open the Payvify settings', 'payvify-woocommerce' ) . '</a></p></div>';
			}
		}

		/**
		 * Webhook entry point (?wc-api=wc_payvify_gateway).
		 */
		public static function handle_webhook() {
			$gateway = self::gateway();
			$method  = isset( $_SERVER['REQUEST_METHOD'] ) ? strtoupper( sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) ) : 'GET';
			if ( 'POST' !== $method ) {
				header( 'Allow: POST' );
				self::send_webhook_response( 405, 'This address accepts signed POST requests from Payvify only.' );
			}
			if ( ! $gateway ) {
				self::send_webhook_response( 503, 'The Payvify gateway is not loaded.' );
			}
			$raw = file_get_contents( 'php://input', false, null, 0, Payvify_WC_Rules::MAX_WEBHOOK_BYTES + 1 ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- raw body is needed for the signature.
			// The signature is a hex string; it is compared verbatim, never stored or printed.
			$signature = isset( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ) ? trim( wp_unslash( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			$result    = $gateway->process_webhook( false === $raw ? '' : $raw, $signature, time() );
			self::send_webhook_response( $result[0], $result[1] );
		}

		/**
		 * Sends a small JSON answer and stops. Never redirects.
		 *
		 * @param int    $code    HTTP status.
		 * @param string $message Short message (shown in the Payvify delivery log).
		 */
		public static function send_webhook_response( $code, $message ) {
			if ( ! headers_sent() ) {
				nocache_headers();
				status_header( (int) $code );
				header( 'Content-Type: application/json; charset=utf-8' );
			}
			echo wp_json_encode(
				array(
					'received' => $code >= 200 && $code < 300,
					'message'  => (string) $message,
				)
			);
			exit;
		}

		/**
		 * When the customer lands on the order received page, ask Payvify for the
		 * invoice status (a webhook may have been blocked).
		 */
		public static function check_on_return() {
			if ( ! function_exists( 'is_order_received_page' ) || ! is_order_received_page() ) {
				return;
			}
			global $wp;
			$order_id = isset( $wp->query_vars['order-received'] ) ? absint( $wp->query_vars['order-received'] ) : 0;
			$key      = isset( $_GET['key'] ) ? wc_clean( wp_unslash( $_GET['key'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the order key is the credential.
			if ( ! $order_id || '' === $key || ! is_string( $key ) ) {
				return;
			}
			$order   = wc_get_order( $order_id );
			$gateway = self::gateway();
			if ( ! $order instanceof WC_Order || ! $gateway || ! hash_equals( (string) $order->get_order_key(), $key ) ) {
				return;
			}
			if ( '' === (string) $order->get_meta( '_payvify_invoice_id' ) ) {
				return;
			}
			if ( ! $order->has_status( Payvify_WC_Rules::AWAITING_STATUSES ) && ! self::was_cancelled_automatically( $order ) ) {
				return;
			}
			// At most one check every 15 seconds per order, however often the page is reloaded.
			$throttle = 'payvify_wc_checked_' . $order->get_id();
			if ( get_transient( $throttle ) ) {
				return;
			}
			set_transient( $throttle, 1, 15 );
			$gateway->check_order( $order, 'return', 8 );
		}

		/**
		 * Message on the order received page while the payment is not confirmed.
		 *
		 * @param int $order_id Order id.
		 */
		public static function thankyou_message( $order_id ) {
			$order = wc_get_order( $order_id );
			if ( ! $order instanceof WC_Order || ! $order->has_status( Payvify_WC_Rules::AWAITING_STATUSES ) ) {
				return;
			}
			$url     = (string) $order->get_meta( '_payvify_payment_url' );
			$status  = (string) $order->get_meta( '_payvify_invoice_status' );
			$expires = strtotime( (string) $order->get_meta( '_payvify_expires_at' ) );
			$open    = Payvify_WC_Rules::is_open_invoice( '' !== $status ? $status : 'pending', false === $expires ? null : $expires, time(), 0 );
			echo '<div class="woocommerce-info payvify-payment-pending" role="status">';
			echo esc_html__( 'We have not received confirmation of your crypto payment yet. If you have paid, it is usually confirmed within a few minutes and the order is updated automatically; this page does not refresh by itself.', 'payvify-woocommerce' );
			if ( $open && '' !== $url ) {
				echo ' <a href="' . esc_url( $url ) . '">' . esc_html__( 'Return to the payment page', 'payvify-woocommerce' ) . '</a>';
			}
			echo '</div>';
		}

		/**
		 * Invoice details on the admin order screen.
		 *
		 * @param WC_Order $order Order.
		 */
		public static function admin_order_details( $order ) {
			if ( ! $order instanceof WC_Order ) {
				return;
			}
			$invoice_id = (string) $order->get_meta( '_payvify_invoice_id' );
			if ( '' === $invoice_id ) {
				return;
			}
			$status  = (string) $order->get_meta( '_payvify_invoice_status' );
			$tx      = (string) $order->get_meta( '_payvify_tx_hash' );
			$network = (string) $order->get_meta( '_payvify_network' );
			$link    = Payvify_WC_Rules::explorer_tx_url( $network, $tx );
			echo '<p class="form-field form-field-wide payvify-order-details"><strong>' . esc_html__( 'Payvify invoice:', 'payvify-woocommerce' ) . '</strong> ';
			echo '<code>' . esc_html( $invoice_id ) . '</code>';
			if ( '' !== $status ) {
				echo ' (' . esc_html( $status ) . ')';
			}
			if ( '' !== $tx ) {
				echo '<br><strong>' . esc_html__( 'Transaction:', 'payvify-woocommerce' ) . '</strong> ';
				if ( '' !== $link ) {
					echo '<a href="' . esc_url( $link ) . '" target="_blank" rel="noopener noreferrer">' . esc_html( $tx ) . '</a>';
				} else {
					echo '<code>' . esc_html( $tx ) . '</code>';
				}
			}
			echo '</p>';
		}

		/**
		 * Test connection button (admin-ajax, nonce and manage_woocommerce).
		 */
		public static function ajax_test_connection() {
			if ( ! check_ajax_referer( self::AJAX_ACTION, 'nonce', false ) ) {
				wp_send_json_error( array( 'message' => __( 'This page has expired. Reload it and try again.', 'payvify-woocommerce' ) ), 403 );
			}
			if ( ! current_user_can( 'manage_woocommerce' ) ) {
				wp_send_json_error( array( 'message' => __( 'You are not allowed to change payment settings.', 'payvify-woocommerce' ) ), 403 );
			}
			$counter = 'payvify_wc_test_' . get_current_user_id();
			$count   = (int) get_transient( $counter );
			if ( $count >= 10 ) {
				wp_send_json_error( array( 'message' => __( 'Too many tests in a minute. Wait a minute and try again.', 'payvify-woocommerce' ) ), 429 );
			}
			set_transient( $counter, $count + 1, 60 );

			$gateway = self::gateway();
			$key     = isset( $_POST['api_key'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['api_key'] ) ) ) : '';
			$base    = isset( $_POST['api_base_url'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['api_base_url'] ) ) ) : '';
			if ( '' === $key && $gateway ) {
				$key = $gateway->api_key;
			}
			if ( '' === $base && $gateway ) {
				$base = $gateway->api_base_url;
			}
			$base = Payvify_WC_Rules::normalize_api_base( $base );
			if ( '' === $base ) {
				wp_send_json_error( array( 'message' => __( 'The Payvify URL must start with https:// (for example https://payvify.io).', 'payvify-woocommerce' ) ) );
			}
			if ( ! Payvify_WC_Rules::is_valid_api_key( $key ) ) {
				wp_send_json_error( array( 'message' => __( 'The API key must be pvf_live_ followed by 48 characters (0-9 and a-f). Copy it again from Dashboard > Developers.', 'payvify-woocommerce' ) ) );
			}

			$result = ( new Payvify_WC_Api( $base, $key ) )->test_connection();
			self::log( 'Test connection answered HTTP ' . $result['status'], 'info' );
			$message = self::test_connection_message( $result['status'] );
			if ( 400 === $result['status'] ) {
				wp_send_json_success( array( 'message' => $message ) );
			}
			wp_send_json_error( array( 'message' => $message ) );
		}

		/**
		 * Plain-language result of the Test connection request.
		 *
		 * @param int $status HTTP status (0 when Payvify was not reached).
		 * @return string
		 */
		public static function test_connection_message( $status ) {
			switch ( (int) $status ) {
				case 400:
					return __( 'Connected. Payvify accepted the API key.', 'payvify-woocommerce' );
				case 401:
					return __( 'Payvify refused the API key. Copy it again from Dashboard > Developers.', 'payvify-woocommerce' );
				case 403:
					return __( 'The Payvify account is suspended. Contact Payvify support.', 'payvify-woocommerce' );
				default:
					return __( 'Payvify could not be reached. Check the Payvify URL and that this server can make outgoing HTTPS requests.', 'payvify-woocommerce' );
			}
		}

		/**
		 * Cron job: asks Payvify about recent orders that still await payment.
		 */
		public static function run_poll() {
			$gateway = self::gateway();
			if ( ! $gateway || ! Payvify_WC_Rules::is_trusted_api_base( $gateway->api_base_url ) || ! function_exists( 'wc_get_orders' ) ) {
				return;
			}
			if ( get_transient( 'payvify_wc_poll_running' ) ) {
				return;
			}
			set_transient( 'payvify_wc_poll_running', 1, 120 );
			$started = microtime( true );
			try {
				$orders = wc_get_orders(
					array(
						'limit'          => 100,
						'status'         => Payvify_WC_Rules::AWAITING_STATUSES,
						'payment_method' => Payvify_WC_Rules::GATEWAY_ID,
						'date_created'   => '>' . ( time() - self::POLL_WINDOW_SECONDS ),
						'orderby'        => 'date',
						'order'          => 'DESC',
						'return'         => 'objects',
					)
				);
				// Orders WooCommerce cancelled automatically while unpaid are checked too:
				// a payment that still arrives completes them again.
				$cancelled = wc_get_orders(
					array(
						'limit'          => 100,
						'status'         => array( 'cancelled' ),
						'payment_method' => Payvify_WC_Rules::GATEWAY_ID,
						'date_created'   => '>' . ( time() - self::POLL_WINDOW_SECONDS ),
						'orderby'        => 'date',
						'order'          => 'DESC',
						'return'         => 'objects',
					)
				);
				$candidates = array();
				foreach ( array_merge( (array) $orders, (array) $cancelled ) as $order ) {
					if ( ! $order instanceof WC_Order || '' === (string) $order->get_meta( '_payvify_invoice_id' ) ) {
						continue;
					}
					if ( $order->has_status( 'cancelled' ) ) {
						$expires = strtotime( (string) $order->get_meta( '_payvify_expires_at' ) );
						if ( ! self::was_cancelled_automatically( $order ) || ( false !== $expires && $expires + Payvify_WC_Rules::LATE_PAYMENT_GRACE_SECONDS < time() ) ) {
							continue;
						}
					}
					$candidates[] = $order;
				}
				// Least recently checked first, so every order gets its turn.
				usort(
					$candidates,
					function ( $a, $b ) {
						return (int) $a->get_meta( '_payvify_last_polled_at' ) <=> (int) $b->get_meta( '_payvify_last_polled_at' );
					}
				);
				$checked = 0;
				foreach ( array_slice( $candidates, 0, self::POLL_BATCH ) as $order ) {
					if ( microtime( true ) - $started > self::POLL_TIME_BUDGET ) {
						break;
					}
					$order->update_meta_data( '_payvify_last_polled_at', time() );
					$order->save_meta_data();
					$gateway->check_order( $order, 'poll', 8 );
					++$checked;
				}
				self::log( 'Status check run: ' . $checked . ' order(s) checked.' );
			} finally {
				delete_transient( 'payvify_wc_poll_running' );
			}
		}

		/**
		 * Registers the payment method with the Cart and Checkout blocks.
		 */
		public static function register_blocks_support() {
			if ( ! class_exists( '\Automattic\WooCommerce\Blocks\Payments\Integrations\AbstractPaymentMethodType' ) ) {
				return;
			}
			payvify_wc_define_blocks_integration();
			add_action(
				'woocommerce_blocks_payment_method_type_registration',
				function ( $registry ) {
					$registry->register( new Payvify_WC_Blocks_Payment_Method() );
				}
			);
		}

		/**
		 * Script that registers the method with the checkout block. Inline, so the
		 * plugin stays one PHP file.
		 *
		 * @return string
		 */
		public static function blocks_script() {
			return <<<'JS'
( function () {
	'use strict';
	var wc = window.wc || {};
	var wp = window.wp || {};
	if ( ! wc.wcBlocksRegistry || ! wc.wcSettings || ! wp.element ) {
		return;
	}
	var el = wp.element.createElement;
	var decode = wp.htmlEntities && wp.htmlEntities.decodeEntities ? wp.htmlEntities.decodeEntities : function ( s ) { return s; };
	var settings = wc.wcSettings;
	var data = null;
	if ( typeof settings.getPaymentMethodData === 'function' ) {
		data = settings.getPaymentMethodData( 'payvify_crypto', null );
	}
	if ( ! data && typeof settings.getSetting === 'function' ) {
		var all = settings.getSetting( 'paymentMethodData', {} ) || {};
		data = all.payvify_crypto || settings.getSetting( 'payvify_crypto_data', null );
	}
	data = data || {};
	var title = decode( data.title || 'Pay with crypto' );
	var description = decode( data.description || '' );
	var currencies = Array.isArray( data.currencies ) ? data.currencies : [ 'USD', 'EUR' ];
	var Content = function () {
		return description ? el( 'p', { className: 'payvify-blocks-description' }, description ) : null;
	};
	var Label = function ( props ) {
		var Base = props && props.components && props.components.PaymentMethodLabel;
		return Base ? el( Base, { text: title } ) : el( 'span', null, title );
	};
	wc.wcBlocksRegistry.registerPaymentMethod( {
		name: 'payvify_crypto',
		label: el( Label, null ),
		content: el( Content, null ),
		edit: el( Content, null ),
		ariaLabel: title,
		placeOrderButtonLabel: data.buttonLabel || 'Continue to payment',
		canMakePayment: function ( args ) {
			var code = args && args.cartTotals && args.cartTotals.currency_code;
			return ! code || currencies.indexOf( String( code ).toUpperCase() ) !== -1;
		},
		supports: { features: Array.isArray( data.supports ) ? data.supports : [ 'products' ] }
	} );
} )();
JS;
		}
	}
}

if ( ! class_exists( 'WC_Gateway_Payvify_Defaults' ) ) {
	/**
	 * Default checkout texts (also used when upgrading from 1.x).
	 */
	final class WC_Gateway_Payvify_Defaults {
		const TITLE        = 'Pay with crypto';
		const DESCRIPTION  = "Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant's wallet.";
		const BUTTON_LABEL = 'Continue to payment';
	}
}

/**
 * Defines WC_Gateway_Payvify. Called on plugins_loaded, once WooCommerce exists.
 */
function payvify_wc_define_gateway() {
	if ( class_exists( 'WC_Gateway_Payvify' ) || ! class_exists( 'WC_Payment_Gateway' ) ) {
		return;
	}

	/**
	 * The Payvify payment gateway. The id "payvify_crypto" is the one version 1.x
	 * used, so saved settings carry over.
	 */
	class WC_Gateway_Payvify extends WC_Payment_Gateway {

		/** @var string */
		public $api_base_url = Payvify_WC_Rules::DEFAULT_API_BASE;

		/** @var string */
		public $api_key = '';

		/** @var string */
		public $webhook_secret = '';

		/** @var string */
		public $coins = Payvify_WC_Rules::COINS_ANY;

		/** @var bool */
		public $debug = false;

		/** @var Payvify_WC_Api|null Overridable for tests. */
		public $api_client = null;

		public function __construct() {
			$this->id                 = Payvify_WC_Rules::GATEWAY_ID;
			$this->has_fields         = false;
			$this->method_title       = __( 'Payvify (crypto)', 'payvify-woocommerce' );
			$this->method_description = __( 'Customers pay in crypto on the Payvify payment page, straight into your own wallet. Orders are marked paid when Payvify confirms the payment.', 'payvify-woocommerce' );
			$this->supports           = array( 'products' );
			$this->order_button_text  = __( 'Continue to payment', 'payvify-woocommerce' );

			$this->init_form_fields();
			$this->init_settings();

			$this->title          = $this->get_option( 'title', WC_Gateway_Payvify_Defaults::TITLE );
			$this->description    = $this->get_option( 'description', WC_Gateway_Payvify_Defaults::DESCRIPTION );
			$this->api_base_url   = Payvify_WC_Rules::normalize_api_base( $this->get_option( 'api_base_url', Payvify_WC_Rules::DEFAULT_API_BASE ) );
			$this->api_key        = trim( (string) $this->get_option( 'api_key', '' ) );
			$this->webhook_secret = trim( (string) $this->get_option( 'webhook_secret', '' ) );
			$this->coins          = Payvify_WC_Rules::sanitize_coins( $this->get_option( 'coins', Payvify_WC_Rules::COINS_ANY ) );
			$this->debug          = 'yes' === $this->get_option( 'debug', 'no' );

			add_action( 'woocommerce_update_options_payment_gateways_' . $this->id, array( $this, 'process_admin_options' ) );
		}

		/**
		 * The webhook URL sent as callback_url with every invoice.
		 *
		 * @return string
		 */
		public function webhook_url() {
			return WC()->api_request_url( Payvify_WC_Plugin::WEBHOOK_API );
		}

		public function init_form_fields() {
			$this->form_fields = array(
				'enabled'         => array(
					'title'   => __( 'Enabled', 'payvify-woocommerce' ),
					'type'    => 'checkbox',
					'label'   => __( 'Offer Payvify crypto payments at checkout', 'payvify-woocommerce' ),
					'default' => 'no',
				),
				'title'           => array(
					'title'       => __( 'Title shown at checkout', 'payvify-woocommerce' ),
					'type'        => 'text',
					'default'     => WC_Gateway_Payvify_Defaults::TITLE,
					'desc_tip'    => true,
					'description' => __( 'The name of this payment method on the checkout page.', 'payvify-woocommerce' ),
				),
				'description'     => array(
					'title'       => __( 'Description', 'payvify-woocommerce' ),
					'type'        => 'textarea',
					'default'     => WC_Gateway_Payvify_Defaults::DESCRIPTION,
					'desc_tip'    => true,
					'description' => __( 'Shown under the title when the customer selects this payment method.', 'payvify-woocommerce' ),
				),
				'api_key'         => array(
					'title'       => __( 'API key', 'payvify-woocommerce' ),
					'type'        => 'password',
					'default'     => '',
					'placeholder' => 'pvf_live_...',
					'description' => __( 'Starts with pvf_live_. In your Payvify dashboard open Developers, click Reveal key and copy it.', 'payvify-woocommerce' ),
					'custom_attributes' => array( 'autocomplete' => 'off' ),
				),
				'webhook_secret'  => array(
					'title'       => __( 'Webhook secret', 'payvify-woocommerce' ),
					'type'        => 'password',
					'default'     => '',
					'placeholder' => 'whsec_...',
					'description' => __( 'Starts with whsec_. In your Payvify dashboard open Developers, click Reveal webhook secret and copy it. It proves that payment messages come from Payvify.', 'payvify-woocommerce' ),
					'custom_attributes' => array( 'autocomplete' => 'off' ),
				),
				'coins'           => array(
					'title'       => __( 'Coins offered', 'payvify-woocommerce' ),
					'type'        => 'select',
					'class'       => 'wc-enhanced-select',
					'default'     => Payvify_WC_Rules::COINS_ANY,
					'options'     => Payvify_WC_Rules::coin_options(),
					'description' => __( 'Recommended: let the customer choose on the Payvify payment page among every coin you have a payout address for. Pick one coin only if every order must be paid with it.', 'payvify-woocommerce' ),
				),
				'api_base_url'    => array(
					'title'       => __( 'Payvify URL', 'payvify-woocommerce' ),
					'type'        => 'text',
					'default'     => Payvify_WC_Rules::DEFAULT_API_BASE,
					'description' => __( 'Leave this as https://payvify.io.', 'payvify-woocommerce' ),
				),
				'webhook_info'    => array(
					'title' => __( 'Webhook URL', 'payvify-woocommerce' ),
					'type'  => 'payvify_webhook',
				),
				'test_connection' => array(
					'title' => __( 'Test connection', 'payvify-woocommerce' ),
					'type'  => 'payvify_test',
				),
				'debug'           => array(
					'title'       => __( 'Debug log', 'payvify-woocommerce' ),
					'type'        => 'checkbox',
					'label'       => __( 'Write a debug log', 'payvify-woocommerce' ),
					'default'     => 'no',
					'description' => __( 'Logs go to WooCommerce > Status > Logs (source "payvify"). The API key and webhook secret are never written. Errors are always logged.', 'payvify-woocommerce' ),
				),
			);
		}

		/**
		 * Password fields are rendered empty, so the saved key and secret never
		 * appear in the page source. Leaving the field empty keeps the saved value.
		 *
		 * @param string $key  Field key.
		 * @param array  $data Field definition.
		 * @return string
		 */
		public function generate_password_html( $key, $data ) {
			$saved = isset( $this->settings[ $key ] ) ? (string) $this->settings[ $key ] : '';
			if ( '' !== $saved ) {
				$data['placeholder'] = __( 'Saved. Leave empty to keep it, or paste a new one.', 'payvify-woocommerce' );
			}
			$this->settings[ $key ] = '';
			$html                   = parent::generate_password_html( $key, $data );
			$this->settings[ $key ] = $saved;
			return $html;
		}

		/**
		 * Read-only webhook URL row.
		 *
		 * @param string $key  Field key.
		 * @param array  $data Field definition.
		 * @return string
		 */
		public function generate_payvify_webhook_html( $key, $data ) {
			$url = $this->webhook_url();
			ob_start();
			?>
			<tr valign="top">
				<th scope="row" class="titledesc"><?php echo esc_html( $data['title'] ); ?></th>
				<td class="forminp">
					<code id="payvify-webhook-url" style="user-select:all;word-break:break-all;"><?php echo esc_html( $url ); ?></code>
					<p class="description"><?php esc_html_e( 'Sent to Payvify with every invoice, so there is nothing to paste anywhere. It is shown so you can allow it in a firewall or Cloudflare rule (POST requests from Payvify must reach it without a redirect or a challenge page).', 'payvify-woocommerce' ); ?></p>
				</td>
			</tr>
			<?php
			return (string) ob_get_clean();
		}

		/**
		 * Test connection row.
		 *
		 * @param string $key  Field key.
		 * @param array  $data Field definition.
		 * @return string
		 */
		public function generate_payvify_test_html( $key, $data ) {
			ob_start();
			?>
			<tr valign="top">
				<th scope="row" class="titledesc"><?php echo esc_html( $data['title'] ); ?></th>
				<td class="forminp">
					<button type="button" class="button" id="payvify-test-connection" data-nonce="<?php echo esc_attr( wp_create_nonce( Payvify_WC_Plugin::AJAX_ACTION ) ); ?>"><?php esc_html_e( 'Test connection', 'payvify-woocommerce' ); ?></button>
					<span id="payvify-test-connection-result" role="status" aria-live="polite" style="margin-left:8px;"></span>
					<p class="description"><?php esc_html_e( 'Checks the API key and Payvify URL typed above, saved or not. Nothing is charged and no invoice is created.', 'payvify-woocommerce' ); ?></p>
				</td>
			</tr>
			<?php
			return (string) ob_get_clean();
		}

		/**
		 * The read-only rows store nothing.
		 *
		 * @param string $key   Field key.
		 * @param mixed  $value Posted value.
		 * @return string
		 */
		public function validate_payvify_webhook_field( $key, $value ) {
			return '';
		}

		/**
		 * @param string $key   Field key.
		 * @param mixed  $value Posted value.
		 * @return string
		 */
		public function validate_payvify_test_field( $key, $value ) {
			return '';
		}

		/**
		 * Reports a settings error on the WooCommerce settings screen.
		 *
		 * @param string $message Error text.
		 */
		private function settings_error( $message ) {
			if ( class_exists( 'WC_Admin_Settings' ) ) {
				WC_Admin_Settings::add_error( $message );
			} else {
				$this->add_error( $message );
			}
		}

		/**
		 * @param string $key   Field key.
		 * @param mixed  $value Posted value.
		 * @return string
		 */
		public function validate_api_key_field( $key, $value ) {
			$value = is_string( $value ) ? trim( wp_unslash( $value ) ) : '';
			$saved = isset( $this->settings[ $key ] ) ? (string) $this->settings[ $key ] : '';
			if ( '' === $value ) {
				return $saved;
			}
			if ( ! Payvify_WC_Rules::is_valid_api_key( $value ) ) {
				$this->settings_error( __( 'The API key was not saved: it must be pvf_live_ followed by 48 characters (0-9 and a-f). Copy it again from Dashboard > Developers.', 'payvify-woocommerce' ) );
				return $saved;
			}
			return $value;
		}

		/**
		 * @param string $key   Field key.
		 * @param mixed  $value Posted value.
		 * @return string
		 */
		public function validate_webhook_secret_field( $key, $value ) {
			$value = is_string( $value ) ? trim( wp_unslash( $value ) ) : '';
			$saved = isset( $this->settings[ $key ] ) ? (string) $this->settings[ $key ] : '';
			if ( '' === $value ) {
				return $saved;
			}
			if ( ! Payvify_WC_Rules::is_valid_webhook_secret( $value ) ) {
				$this->settings_error( __( 'The webhook secret was not saved: it must be whsec_ followed by 48 characters (0-9 and a-f). Copy it again from Dashboard > Developers.', 'payvify-woocommerce' ) );
				return $saved;
			}
			return $value;
		}

		/**
		 * @param string $key   Field key.
		 * @param mixed  $value Posted value.
		 * @return string
		 */
		public function validate_api_base_url_field( $key, $value ) {
			$raw        = is_string( $value ) ? trim( wp_unslash( $value ) ) : '';
			$normalized = Payvify_WC_Rules::normalize_api_base( $raw );
			if ( '' === $normalized ) {
				$this->settings_error( __( 'The Payvify URL was not saved: it must start with https:// (for example https://payvify.io).', 'payvify-woocommerce' ) );
				$saved = isset( $this->settings[ $key ] ) ? (string) $this->settings[ $key ] : '';
				return '' !== Payvify_WC_Rules::normalize_api_base( $saved ) ? $saved : Payvify_WC_Rules::DEFAULT_API_BASE;
			}
			return $normalized;
		}

		/**
		 * @param string $key   Field key.
		 * @param mixed  $value Posted value.
		 * @return string
		 */
		public function validate_coins_field( $key, $value ) {
			return Payvify_WC_Rules::sanitize_coins( is_string( $value ) ? wp_unslash( $value ) : '' );
		}

		public function admin_options() {
			$currency = get_woocommerce_currency();
			if ( ! Payvify_WC_Rules::is_supported_currency( $currency ) ) {
				echo '<div class="notice notice-error inline"><p>' . esc_html(
					sprintf(
						/* translators: %s: store currency code */
						__( 'Payvify is hidden at checkout: your store currency is %s, and Payvify accepts prices in US dollars (USD) or euros (EUR) only. WooCommerce has no exchange rates of its own, so change the currency under WooCommerce > Settings > General to offer Payvify.', 'payvify-woocommerce' ),
						$currency
					)
				) . '</p></div>';
			}
			parent::admin_options();
			$this->print_admin_script();
		}

		/**
		 * Script for the Test connection button.
		 */
		private function print_admin_script() {
			$fallback = __( 'Payvify could not be reached.', 'payvify-woocommerce' );
			$checking = __( 'Checking...', 'payvify-woocommerce' );
			?>
			<script>
			( function () {
				var button = document.getElementById( 'payvify-test-connection' );
				var output = document.getElementById( 'payvify-test-connection-result' );
				if ( ! button || ! output || ! window.fetch || ! window.FormData ) {
					return;
				}
				button.addEventListener( 'click', function () {
					var key = document.getElementById( 'woocommerce_payvify_crypto_api_key' );
					var base = document.getElementById( 'woocommerce_payvify_crypto_api_base_url' );
					var body = new FormData();
					body.append( 'action', <?php echo wp_json_encode( Payvify_WC_Plugin::AJAX_ACTION ); ?> );
					body.append( 'nonce', button.getAttribute( 'data-nonce' ) || '' );
					body.append( 'api_key', key ? key.value : '' );
					body.append( 'api_base_url', base ? base.value : '' );
					button.disabled = true;
					output.style.color = '';
					output.textContent = <?php echo wp_json_encode( $checking ); ?>;
					window.fetch( window.ajaxurl, { method: 'POST', credentials: 'same-origin', body: body } )
						.then( function ( response ) { return response.json(); } )
						.then( function ( json ) {
							var ok = !! ( json && json.success );
							output.textContent = json && json.data && json.data.message ? json.data.message : <?php echo wp_json_encode( $fallback ); ?>;
							output.style.color = ok ? '#007017' : '#b32d2e';
						} )
						.catch( function () {
							output.textContent = <?php echo wp_json_encode( $fallback ); ?>;
							output.style.color = '#b32d2e';
						} )
						.then( function () { button.disabled = false; } );
				} );
			} )();
			</script>
			<?php
		}

		/**
		 * Key, secret and URL are present and well formed.
		 *
		 * @return bool
		 */
		public function is_configured() {
			return Payvify_WC_Rules::is_valid_api_key( $this->api_key )
				&& Payvify_WC_Rules::is_valid_webhook_secret( $this->webhook_secret )
				&& '' !== $this->api_base_url;
		}

		/**
		 * WooCommerce asks this when the gateway is switched on from the list.
		 *
		 * @return bool
		 */
		public function needs_setup() {
			return ! $this->is_configured();
		}

		/**
		 * Offered only for USD and EUR stores, and only once it is configured.
		 *
		 * @return bool
		 */
		public function is_available() {
			if ( ! parent::is_available() || ! $this->is_configured() ) {
				return false;
			}
			if ( ! Payvify_WC_Rules::is_supported_currency( get_woocommerce_currency() ) ) {
				return false;
			}
			$order_id = absint( get_query_var( 'order-pay' ) );
			if ( $order_id > 0 ) {
				$order = wc_get_order( $order_id );
				if ( $order instanceof WC_Order && ! Payvify_WC_Rules::is_supported_currency( $order->get_currency() ) ) {
					return false;
				}
			}
			return true;
		}

		public function payment_fields() {
			$description = $this->get_description();
			if ( '' !== trim( (string) $description ) ) {
				echo wp_kses_post( wpautop( wptexturize( $description ) ) );
			}
		}

		/**
		 * Explorer link for the transaction id on the order screen.
		 *
		 * @param WC_Order $order Order.
		 * @return string
		 */
		public function get_transaction_url( $order ) {
			$url = Payvify_WC_Rules::explorer_tx_url( (string) $order->get_meta( '_payvify_network' ), (string) $order->get_transaction_id() );
			return apply_filters( 'woocommerce_get_transaction_url', $url, $order, $this );
		}

		/**
		 * @return Payvify_WC_Api
		 */
		public function api() {
			if ( $this->api_client instanceof Payvify_WC_Api ) {
				return $this->api_client;
			}
			return new Payvify_WC_Api( $this->api_base_url, $this->api_key );
		}

		/**
		 * Creates (or reuses) the Payvify invoice and sends the customer to it.
		 *
		 * @param int $order_id Order id.
		 * @return array
		 */
		public function process_payment( $order_id ) {
			$order = wc_get_order( $order_id );
			if ( ! $order instanceof WC_Order ) {
				return $this->payment_failed( null, 'order ' . (int) $order_id . ' was not found' );
			}
			$currency = strtoupper( (string) $order->get_currency() );
			if ( ! Payvify_WC_Rules::is_supported_currency( $currency ) ) {
				return $this->payment_failed( $order, 'the order currency is ' . $currency . '; Payvify accepts USD or EUR only' );
			}
			if ( ! $this->is_configured() ) {
				return $this->payment_failed( $order, 'the API key, webhook secret or Payvify URL is missing or invalid in the Payvify settings' );
			}
			$amount = round( (float) $order->get_total(), 2 );
			if ( $amount <= 0 ) {
				return $this->payment_failed( $order, 'the order total is not above zero' );
			}

			// The cart is not emptied here: WooCommerce clears it on the order received
			// page or once the order is paid, so a customer who comes back from the
			// payment page can still choose another payment method.
			$reuse = $this->reusable_invoice( $order, $amount, $currency );
			if ( 'paid' === $reuse ) {
				return array(
					'result'   => 'success',
					'redirect' => $this->get_return_url( $order ),
				);
			}
			if ( '' !== $reuse ) {
				Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': reusing open invoice ' . $order->get_meta( '_payvify_invoice_id' ) );
				return array(
					'result'   => 'success',
					'redirect' => $reuse,
				);
			}

			$previous = (string) $order->get_meta( '_payvify_invoice_id' );
			$payload  = $this->invoice_payload( $order, $amount, $currency );
			if ( '' !== $previous ) {
				// A new invoice is wanted because the stored one cannot be used (expired,
				// about to expire or made for another total). Naming it makes this request
				// differ from the one that created it, so Payvify does not hand it back.
				$payload['metadata']['replaces_invoice'] = $previous;
			}
			$result  = $this->api()->create_invoice( $payload );
			$body    = is_array( $result['body'] ) ? $result['body'] : array();
			$id      = isset( $body['invoice_id'] ) && is_string( $body['invoice_id'] ) ? $body['invoice_id'] : '';
			$url     = isset( $body['payment_url'] ) && is_string( $body['payment_url'] ) ? $body['payment_url'] : '';
			$scheme  = strtolower( (string) wp_parse_url( $url, PHP_URL_SCHEME ) );

			// 201: a new invoice. 200: Payvify handed back the invoice it already holds
			// open for this exact request (a repeated or concurrent request).
			if ( ! $result['ok'] || ! in_array( (int) $result['status'], array( 200, 201 ), true ) || ! preg_match( '/^inv_[A-Za-z0-9_]{1,64}$/', $id ) || ! in_array( $scheme, array( 'https', 'http' ), true ) ) {
				$detail = 'HTTP ' . $result['status'] . ( '' !== $result['error'] ? ' - ' . $result['error'] : '' );
				return $this->payment_failed( $order, 'Payvify did not create the invoice (' . $detail . ')' );
			}
			$mismatch = Payvify_WC_Rules::created_invoice_mismatch( $body, $payload );
			if ( '' !== $mismatch ) {
				return $this->payment_failed( $order, 'Payvify answered with invoice ' . $id . ', which does not belong to this order (' . $mismatch . '). It was not used. Each shop must use its own Payvify store and API key (Dashboard > Developers on payvify.io)' );
			}

			$created = 201 === (int) $result['status'];
			if ( ! $created && $previous === $id ) {
				// The stored invoice itself came back: nothing new was created or changed.
				Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': Payvify handed back the stored invoice ' . $id . ' (HTTP 200); the customer is sent to it.' );
				$stored = (string) $order->get_meta( '_payvify_payment_url' );
				return array(
					'result'   => 'success',
					'redirect' => '' !== $stored ? $stored : $url,
				);
			}

			if ( '' !== $previous && $previous !== $id ) {
				$this->remember_previous_invoice( $order, $previous );
			}
			$order->update_meta_data( '_payvify_invoice_id', $id );
			$order->update_meta_data( '_payvify_payment_url', esc_url_raw( $url ) );
			$order->update_meta_data( '_payvify_expires_at', isset( $body['expires_at'] ) && is_string( $body['expires_at'] ) ? substr( $body['expires_at'], 0, 40 ) : '' );
			$order->update_meta_data( '_payvify_amount_currency', $currency );
			$order->update_meta_data( '_payvify_amount', Payvify_WC_Rules::format_cents( (int) round( $amount * 100 ) ) );
			$order->update_meta_data( '_payvify_invoice_status', 'pending' );
			$coins  = Payvify_WC_Rules::parse_coins( $this->coins );
			$amount_text = Payvify_WC_Rules::format_cents( (int) round( $amount * 100 ) );
			$choice = $coins ? $coins['currency'] . ' on ' . Payvify_WC_Rules::network_name( $coins['network'] ) : __( 'customer chooses the coin', 'payvify-woocommerce' );
			if ( $created ) {
				$order->update_meta_data( '_payvify_invoice_created_at', time() );
				$order->add_order_note(
					sprintf(
						/* translators: 1: invoice id, 2: amount, 3: currency, 4: coin choice */
						__( 'Payvify invoice %1$s created for %2$s %3$s (%4$s). Waiting for the customer to pay on the Payvify payment page.', 'payvify-woocommerce' ),
						$id,
						$amount_text,
						$currency,
						$choice
					)
				);
			} else {
				$order->add_order_note(
					sprintf(
						/* translators: 1: invoice id, 2: amount, 3: currency, 4: coin choice */
						__( 'Payvify invoice %1$s for %2$s %3$s (%4$s) was already open for this order and is used again. Waiting for the customer to pay on the Payvify payment page.', 'payvify-woocommerce' ),
						$id,
						$amount_text,
						$currency,
						$choice
					)
				);
			}
			$order->save();
			Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': invoice ' . $id . ( $created ? ' created' : ' already open, used again' ) . ' (HTTP ' . $result['status'] . ').', 'info' );

			return array(
				'result'   => 'success',
				'redirect' => $url,
			);
		}

		/**
		 * The JSON body of POST /api/v1/invoices for an order.
		 *
		 * @param WC_Order $order    Order.
		 * @param float    $amount   Total, 2 decimals.
		 * @param string   $currency USD or EUR.
		 * @return array
		 */
		public function invoice_payload( $order, $amount, $currency ) {
			$store   = wp_specialchars_decode( (string) get_bloginfo( 'name' ), ENT_QUOTES );
			$payload = array(
				'amount'          => (float) $amount,
				'amount_currency' => $currency,
				'order_id'        => (string) $order->get_id(),
				'description'     => Payvify_WC_Rules::invoice_description( (string) $order->get_order_number(), $store ),
				'callback_url'    => $this->webhook_url(),
				'success_url'     => $this->get_return_url( $order ),
				'metadata'        => array(
					'platform'         => 'woocommerce',
					'platform_version' => defined( 'WC_VERSION' ) ? (string) WC_VERSION : '',
					'plugin_version'   => PAYVIFY_WC_VERSION,
					'order_ref'        => (string) $order->get_order_number(),
					'store_url'        => home_url( '/' ),
				),
			);
			$coins = Payvify_WC_Rules::parse_coins( $this->coins );
			if ( $coins ) {
				$payload['network']  = $coins['network'];
				$payload['currency'] = $coins['currency'];
			}
			return $payload;
		}

		/**
		 * The payment URL of a stored invoice that can still be paid, "paid" when
		 * asking Payvify showed the order is now paid, or "" to create a new one.
		 *
		 * @param WC_Order $order    Order.
		 * @param float    $amount   Current total.
		 * @param string   $currency Current currency.
		 * @return string
		 */
		private function reusable_invoice( $order, $amount, $currency ) {
			$id  = (string) $order->get_meta( '_payvify_invoice_id' );
			$url = (string) $order->get_meta( '_payvify_payment_url' );
			if ( '' === $id || '' === $url ) {
				return '';
			}
			$same_amount = (string) $order->get_meta( '_payvify_amount' ) === Payvify_WC_Rules::format_cents( (int) round( $amount * 100 ) )
				&& (string) $order->get_meta( '_payvify_amount_currency' ) === $currency;
			if ( ! $same_amount ) {
				return '';
			}
			$expires = strtotime( (string) $order->get_meta( '_payvify_expires_at' ) );
			$expires = false === $expires ? null : $expires;

			$status = '';
			if ( Payvify_WC_Rules::is_trusted_api_base( $this->api_base_url ) ) {
				$result = $this->api()->get_invoice( $id, 8 );
				if ( $result['ok'] ) {
					$invoice = Payvify_WC_Rules::normalize_invoice( $result['body'] );
					if ( $invoice['invoice_id'] === $id && ( '' === $invoice['order_id'] || $invoice['order_id'] === (string) $order->get_id() ) ) {
						$this->apply_invoice_state( $order, $invoice, 'checkout' );
						$order = wc_get_order( $order->get_id() );
						if ( $order instanceof WC_Order && $order->is_paid() ) {
							return 'paid';
						}
						$status = $invoice['status'];
						// Payvify's own expiry time is the one that counts.
						$reported = '' !== $invoice['expires_at'] ? strtotime( $invoice['expires_at'] ) : false;
						if ( false !== $reported ) {
							$expires = $reported;
						}
					}
				}
			}
			if ( '' === $status ) {
				// Payvify did not answer: rely on the stored expiry.
				$status = 'pending';
			}
			// Reused only with enough time left to pay; otherwise a new invoice with a
			// full payment window is created (a confirming one is always reused).
			return Payvify_WC_Rules::is_open_invoice( $status, $expires, time() ) ? $url : '';
		}

		/**
		 * @param WC_Order $order      Order.
		 * @param string   $invoice_id Earlier invoice id.
		 */
		private function remember_previous_invoice( $order, $invoice_id ) {
			$list = $order->get_meta( '_payvify_previous_invoices' );
			$list = is_array( $list ) ? $list : array();
			$list[] = array(
				'id'       => $invoice_id,
				'currency' => (string) $order->get_meta( '_payvify_amount_currency' ),
				'amount'   => (string) $order->get_meta( '_payvify_amount' ),
			);
			$order->update_meta_data( '_payvify_previous_invoices', array_slice( $list, -10 ) );
		}

		/**
		 * The currency an invoice of this order was made in, or "" when the invoice
		 * does not belong to the order.
		 *
		 * @param WC_Order $order      Order.
		 * @param string   $invoice_id Invoice id.
		 * @return string
		 */
		public function invoice_currency_for( $order, $invoice_id ) {
			if ( '' === $invoice_id ) {
				return '';
			}
			if ( (string) $order->get_meta( '_payvify_invoice_id' ) === $invoice_id ) {
				$currency = (string) $order->get_meta( '_payvify_amount_currency' );
				return '' !== $currency ? $currency : 'USD';
			}
			$list = $order->get_meta( '_payvify_previous_invoices' );
			foreach ( is_array( $list ) ? $list : array() as $entry ) {
				if ( is_array( $entry ) && isset( $entry['id'] ) && $entry['id'] === $invoice_id ) {
					return ! empty( $entry['currency'] ) ? (string) $entry['currency'] : 'USD';
				}
			}
			return '';
		}

		/**
		 * Short message for the customer, details for the merchant.
		 *
		 * @param WC_Order|null $order  Order.
		 * @param string        $detail What went wrong (no secrets).
		 * @return array
		 */
		private function payment_failed( $order, $detail ) {
			$message = __( 'We could not start the crypto payment. Please try again or choose another payment method.', 'payvify-woocommerce' );
			// wc_add_notice() needs a customer session (checkout, pay for order, Store API).
			if ( function_exists( 'WC' ) && WC() && ! empty( WC()->session ) ) {
				wc_add_notice( $message, 'error' );
			}
			if ( $order instanceof WC_Order ) {
				$order->add_order_note(
					sprintf(
						/* translators: %s: technical reason */
						__( 'Payvify payment could not start: %s.', 'payvify-woocommerce' ),
						Payvify_WC_Rules::redact( $detail )
					)
				);
			}
			Payvify_WC_Plugin::log( 'Order ' . ( $order instanceof WC_Order ? $order->get_id() : '?' ) . ': ' . $detail, 'error' );
			return array(
				'result'  => 'failure',
				'message' => $message,
			);
		}

		/**
		 * Asks Payvify for the invoice of an order and applies the answer.
		 *
		 * @param WC_Order $order   Order.
		 * @param string   $source  "return" or "poll".
		 * @param int      $timeout Seconds.
		 */
		public function check_order( $order, $source, $timeout = 8 ) {
			$id = (string) $order->get_meta( '_payvify_invoice_id' );
			if ( '' === $id || ! Payvify_WC_Rules::is_trusted_api_base( $this->api_base_url ) ) {
				return;
			}
			$result = $this->api()->get_invoice( $id, $timeout );
			if ( ! $result['ok'] ) {
				Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': status check for ' . $id . ' failed (HTTP ' . $result['status'] . ( '' !== $result['error'] ? ' - ' . $result['error'] : '' ) . ').', 404 === $result['status'] ? 'warning' : 'debug' );
				return;
			}
			$invoice = Payvify_WC_Rules::normalize_invoice( $result['body'] );
			if ( $invoice['invoice_id'] !== $id || ( '' !== $invoice['order_id'] && $invoice['order_id'] !== (string) $order->get_id() ) ) {
				Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': status check answered for another invoice or order; ignored.', 'warning' );
				return;
			}
			$outcome = $this->apply_invoice_state( $order, $invoice, $source );
			Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': ' . $source . ' check of ' . $id . ' is ' . $invoice['status'] . ': ' . $outcome[1] );
		}

		/**
		 * Handles one verified webhook body. Returns [HTTP status, message].
		 *
		 * @param string $raw_body  Raw body.
		 * @param string $signature X-Payvify-Signature header.
		 * @param int    $now       Current Unix time.
		 * @return array{0:int,1:string}
		 */
		public function process_webhook( $raw_body, $signature, $now ) {
			if ( strlen( (string) $raw_body ) > Payvify_WC_Rules::MAX_WEBHOOK_BYTES ) {
				return array( 413, 'Payload too large' );
			}
			// Nothing is read or looked up before the signature is checked.
			if ( ! Payvify_WC_Rules::signature_matches( (string) $raw_body, (string) $signature, $this->webhook_secret ) ) {
				// Debug level only: unsigned traffic must not be able to fill the log.
				Payvify_WC_Plugin::log( 'Webhook refused: missing or invalid signature. If real Payvify deliveries fail with 401, paste the webhook secret again.' );
				return array( 401, 'Invalid or missing signature' );
			}
			$data = json_decode( (string) $raw_body, true );
			if ( ! is_array( $data ) ) {
				return array( 400, 'Malformed JSON' );
			}
			if ( ! Payvify_WC_Rules::timestamp_is_fresh( isset( $data['timestamp'] ) ? $data['timestamp'] : null, $now ) ) {
				Payvify_WC_Plugin::log( 'Webhook refused: timestamp missing or more than 15 minutes from the server clock. Check the server time.', 'warning' );
				return array( 400, 'Stale or missing timestamp' );
			}
			$invoice = Payvify_WC_Rules::normalize_invoice( $data );
			if ( '' === $invoice['invoice_id'] ) {
				return array( 400, 'Missing invoice_id' );
			}
			$order_id = ctype_digit( $invoice['order_id'] ) ? (int) $invoice['order_id'] : 0;
			$order    = $order_id > 0 ? wc_get_order( $order_id ) : false;
			if ( ! $order instanceof WC_Order ) {
				return array( 404, 'Order not found' );
			}
			if ( '' === $this->invoice_currency_for( $order, $invoice['invoice_id'] ) ) {
				Payvify_WC_Plugin::log( 'Webhook refused for order ' . $order->get_id() . ': invoice ' . $invoice['invoice_id'] . ' does not belong to it.', 'warning' );
				return array( 400, 'Invoice does not belong to this order' );
			}
			// Invoices created by version 1.x carry the order key in their metadata.
			if ( isset( $data['metadata']['wc_order_key'] ) && is_string( $data['metadata']['wc_order_key'] ) && '' !== $data['metadata']['wc_order_key']
				&& ! hash_equals( (string) $order->get_order_key(), $data['metadata']['wc_order_key'] ) ) {
				return array( 400, 'Order key mismatch' );
			}
			return $this->apply_invoice_state( $order, $invoice, 'webhook' );
		}

		/**
		 * Applies an invoice status to its order. Shared by the webhook, the return
		 * page check, the cron check and checkout. Returns [HTTP status, message].
		 *
		 * @param WC_Order $order   Order.
		 * @param array    $invoice Normalised invoice.
		 * @param string   $source  Where the status came from.
		 * @return array{0:int,1:string}
		 */
		public function apply_invoice_state( $order, array $invoice, $source ) {
			$is_current = (string) $order->get_meta( '_payvify_invoice_id' ) === $invoice['invoice_id'];

			switch ( $invoice['status'] ) {
				case 'paid':
					return $this->apply_paid( $order, $invoice, $source );

				case 'expired':
					if ( $is_current && $order->has_status( Payvify_WC_Rules::AWAITING_STATUSES ) ) {
						$this->set_invoice_status( $order, 'expired' );
						if ( $order->has_status( 'on-hold' ) && (string) $order->get_meta( '_payvify_on_hold' ) === $invoice['invoice_id'] ) {
							// Put on hold for a payment that never confirmed: the customer can pay again.
							$order->delete_meta_data( '_payvify_on_hold' );
							$order->update_status( 'pending', __( 'The Payvify payment that was waiting for confirmations did not complete.', 'payvify-woocommerce' ) );
						}
						$this->note_once(
							$order,
							'expired:' . $invoice['invoice_id'],
							sprintf(
								/* translators: %s: invoice id */
								__( 'Payvify invoice expired without payment (%s). The order is still awaiting payment; if the customer pays again, a new invoice is created.', 'payvify-woocommerce' ),
								$invoice['invoice_id']
							)
						);
					}
					return array( 200, 'Expiry recorded' );

				case 'confirming':
					if ( $is_current ) {
						$this->set_invoice_status( $order, 'confirming' );
						if ( $order->has_status( array( 'pending', 'failed' ) ) ) {
							// The payment was sent and waits for network confirmations, which can
							// take longer than WooCommerce holds stock for an unpaid order. On hold,
							// the order is never cancelled for being unpaid, and it is marked paid
							// once Payvify confirms the payment.
							$order->update_meta_data( '_payvify_on_hold', $invoice['invoice_id'] );
							$order->update_status(
								'on-hold',
								sprintf(
									/* translators: %s: invoice id */
									__( 'Payvify sees the payment for invoice %s and is waiting for network confirmations. The order is on hold until the payment is confirmed.', 'payvify-woocommerce' ),
									$invoice['invoice_id']
								)
							);
						}
					}
					return array( 200, 'Status acknowledged' );

				case 'pending':
					if ( $is_current ) {
						$this->set_invoice_status( $order, 'pending' );
					}
					return array( 200, 'Status acknowledged' );

				default:
					return array( 200, 'Status ignored' );
			}
		}

		/**
		 * @param WC_Order $order  Order.
		 * @param string   $status Invoice status.
		 */
		private function set_invoice_status( $order, $status ) {
			if ( (string) $order->get_meta( '_payvify_invoice_status' ) !== $status ) {
				$order->update_meta_data( '_payvify_invoice_status', $status );
				$order->save();
			}
		}

		/**
		 * Adds an order note once per key, so retries and repeated checks do not
		 * flood the order with the same message.
		 *
		 * @param WC_Order $order Order.
		 * @param string   $key   Dedupe key.
		 * @param string   $note  Note text.
		 */
		private function note_once( $order, $key, $note ) {
			$done = $order->get_meta( '_payvify_notes_done' );
			$done = is_array( $done ) ? $done : array();
			if ( in_array( $key, $done, true ) ) {
				return;
			}
			$done[] = $key;
			$order->update_meta_data( '_payvify_notes_done', array_slice( $done, -50 ) );
			$order->add_order_note( $note );
			$order->save();
		}

		/**
		 * The "paid" rules: same payment again is a no-op; wrong amount, an already
		 * paid order or a cancelled or refunded order only get a note; an order
		 * still awaiting payment is marked paid once.
		 *
		 * @param WC_Order $order   Order.
		 * @param array    $invoice Normalised invoice.
		 * @param string   $source  Where the status came from.
		 * @return array{0:int,1:string}
		 */
		private function apply_paid( $order, array $invoice, $source ) {
			$lock    = 'order_' . $order->get_id();
			$waited  = 0;
			$granted = Payvify_WC_Plugin::acquire_lock( $lock, 30 );
			while ( ! $granted && $waited < 12 ) {
				usleep( 250000 );
				++$waited;
				$granted = Payvify_WC_Plugin::acquire_lock( $lock, 30 );
			}
			if ( ! $granted ) {
				return array( 503, 'Order is being updated; retry later' );
			}

			try {
				// Read the order again now that no other request can change it.
				$fresh = wc_get_order( $order->get_id() );
				$order = $fresh instanceof WC_Order ? $fresh : $order;
				$tx    = $invoice['tx_hash'];

				$applied_tx      = (string) $order->get_meta( '_payvify_tx_hash' );
				$applied_invoice = (string) $order->get_meta( '_payvify_paid_invoice_id' );
				if ( ( '' !== $tx && ( $applied_tx === $tx || (string) $order->get_transaction_id() === $tx ) )
					|| ( '' === $tx && '' !== $applied_invoice && $applied_invoice === $invoice['invoice_id'] ) ) {
					return array( 200, 'Payment already recorded' );
				}

				$shown_tx = '' !== $tx ? $tx : __( 'not given', 'payvify-woocommerce' );
				$check    = Payvify_WC_Rules::amount_check( $invoice, (float) $order->get_total(), (string) $order->get_currency(), $this->invoice_currency_for( $order, $invoice['invoice_id'] ) );
				if ( ! $check['ok'] ) {
					$this->note_once(
						$order,
						'amount:' . $invoice['invoice_id'] . ':' . $tx,
						sprintf(
							/* translators: 1: invoice id, 2: invoice amount, 3: order amount, 4: transaction */
							__( 'Payvify payment needs manual review: invoice %1$s was for %2$s but the order total is %3$s. The order was not changed. Transaction: %4$s', 'payvify-woocommerce' ),
							$invoice['invoice_id'],
							$check['invoice'],
							$check['order'],
							$shown_tx
						)
					);
					Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': paid invoice ' . $invoice['invoice_id'] . ' does not match the order total (' . $check['invoice'] . ' vs ' . $check['order'] . ').', 'warning' );
					return array( 200, 'Amount mismatch recorded for manual review' );
				}

				if ( $order->is_paid() ) {
					$this->note_once(
						$order,
						'paid-twice:' . $invoice['invoice_id'] . ':' . $tx,
						sprintf(
							/* translators: 1: invoice id, 2: transaction */
							__( 'Payvify payment received for invoice %1$s, but this order was already paid. Check whether the customer paid twice; refunds are sent from your own wallet. Transaction: %2$s', 'payvify-woocommerce' ),
							$invoice['invoice_id'],
							$shown_tx
						)
					);
					return array( 200, 'Order already paid' );
				}

				$restored = false;
				if ( ! $order->has_status( Payvify_WC_Rules::AWAITING_STATUSES ) ) {
					if ( ! Payvify_WC_Plugin::was_cancelled_automatically( $order ) ) {
						// Cancelled or refunded by a person, or in another state: they decide.
						$this->note_once(
							$order,
							'state:' . $invoice['invoice_id'] . ':' . $tx,
							sprintf(
								/* translators: 1: order status, 2: transaction */
								__( 'Payvify payment received while the order status was "%1$s". The order was not changed; review it manually. Transaction: %2$s', 'payvify-woocommerce' ),
								function_exists( 'wc_get_order_status_name' ) ? wc_get_order_status_name( $order->get_status() ) : $order->get_status(),
								$shown_tx
							)
						);
						return array( 200, 'Order is not awaiting payment; recorded for manual review' );
					}
					// WooCommerce cancelled the order only because it was still unpaid when the
					// stock hold ran out; the customer has now paid the full amount for it.
					// Back to pending first, so it is completed like any other paid order.
					$order->delete_meta_data( '_payvify_auto_cancelled' );
					$order->update_status( 'pending', __( 'Payvify confirmed a payment for this order after WooCommerce had cancelled it as unpaid.', 'payvify-woocommerce' ) );
					$restored = true;
				}

				if ( $order->get_payment_method() !== $this->id ) {
					$order->set_payment_method( $this );
				}
				$order->update_meta_data( '_payvify_tx_hash', $tx );
				$order->update_meta_data( '_payvify_paid_invoice_id', $invoice['invoice_id'] );
				$order->update_meta_data( '_payvify_network', $invoice['network'] );
				$order->update_meta_data( '_payvify_currency', $invoice['currency'] );
				$order->update_meta_data( '_payvify_pay_amount', $invoice['pay_amount'] );
				$order->update_meta_data( '_payvify_invoice_status', 'paid' );
				$order->add_order_note(
					sprintf(
						/* translators: 1: coin amount, 2: coin, 3: network, 4: transaction */
						__( 'Payvify payment confirmed: %1$s %2$s on %3$s. Transaction: %4$s', 'payvify-woocommerce' ),
						'' !== $invoice['pay_amount'] ? $invoice['pay_amount'] : '?',
						'' !== $invoice['currency'] ? $invoice['currency'] : '?',
						Payvify_WC_Rules::network_name( $invoice['network'] ),
						$shown_tx
					)
				);
				if ( $restored ) {
					$order->add_order_note( __( 'This order had been cancelled automatically by WooCommerce because it was unpaid when the stock hold ran out, and is now marked paid. Its items went back to stock when it was cancelled and are taken from stock again now: check the stock levels.', 'payvify-woocommerce' ) );
				}
				$order->delete_meta_data( '_payvify_on_hold' );
				$order->save();
				$order->payment_complete( $tx );
				Payvify_WC_Plugin::log( 'Order ' . $order->get_id() . ': marked paid from ' . $source . ' (invoice ' . $invoice['invoice_id'] . ')' . ( $restored ? ' after WooCommerce had cancelled it as unpaid' : '' ) . '.', $restored ? 'warning' : 'info' );
				return array( 200, $restored ? 'Order marked paid after an automatic cancellation' : 'Order marked paid' );
			} finally {
				Payvify_WC_Plugin::release_lock( $lock );
			}
		}
	}
}

/**
 * Defines the Cart and Checkout blocks integration. Called only when the
 * blocks classes exist.
 */
function payvify_wc_define_blocks_integration() {
	if ( class_exists( 'Payvify_WC_Blocks_Payment_Method' ) ) {
		return;
	}

	/**
	 * Makes the gateway available in the Cart and Checkout blocks.
	 */
	final class Payvify_WC_Blocks_Payment_Method extends \Automattic\WooCommerce\Blocks\Payments\Integrations\AbstractPaymentMethodType {

		/** @var string */
		protected $name = 'payvify_crypto';

		public function initialize() {
			$settings       = get_option( 'woocommerce_payvify_crypto_settings', array() );
			$this->settings = is_array( $settings ) ? $settings : array();
		}

		/**
		 * @return bool
		 */
		public function is_active() {
			$gateway = Payvify_WC_Plugin::gateway();
			return $gateway ? $gateway->is_available() : false;
		}

		/**
		 * @return string[]
		 */
		public function get_payment_method_script_handles() {
			if ( ! wp_script_is( 'payvify-blocks', 'registered' ) ) {
				wp_register_script( 'payvify-blocks', '', array( 'wc-blocks-registry', 'wc-settings', 'wp-element', 'wp-html-entities' ), PAYVIFY_WC_VERSION, true );
				wp_add_inline_script( 'payvify-blocks', Payvify_WC_Plugin::blocks_script() );
			}
			return array( 'payvify-blocks' );
		}

		/**
		 * @return array
		 */
		public function get_payment_method_data() {
			$gateway = Payvify_WC_Plugin::gateway();
			return array(
				'title'       => $gateway ? $gateway->get_title() : $this->get_setting( 'title', WC_Gateway_Payvify_Defaults::TITLE ),
				'description' => $gateway ? $gateway->get_description() : $this->get_setting( 'description', WC_Gateway_Payvify_Defaults::DESCRIPTION ),
				'buttonLabel' => WC_Gateway_Payvify_Defaults::BUTTON_LABEL,
				'currencies'  => array( 'USD', 'EUR' ),
				'supports'    => array( 'products' ),
			);
		}
	}
}

Payvify_WC_Plugin::boot();
