<?php
/**
 * Plugin Name:       Payvify for Easy Digital Downloads
 * Plugin URI:        https://payvify.io/integrations/easy-digital-downloads
 * Description:       Accept crypto payments in Easy Digital Downloads. Customers pay in USDC, USDT, EURC, Bitcoin, Ethereum, Solana, Litecoin, Dogecoin, TRON, POL or BNB, straight into your own wallet through Payvify, and orders are completed automatically.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires Plugins:  easy-digital-downloads
 * Author:            Payvify
 * Author URI:        https://payvify.io
 * License:           MIT
 * License URI:       https://opensource.org/licenses/MIT
 * Text Domain:       payvify-edd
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
 * - When the customer clicks Purchase, the plugin records a pending order,
 *   creates a Payvify invoice for its total (USD or EUR) and sends the customer
 *   to the Payvify payment page. The money goes straight to the merchant's own
 *   wallet; Payvify never holds it.
 * - Payvify calls ?edd-listener=payvify with a signed message when the invoice
 *   is paid. The plugin checks the signature, the timestamp, the invoice and the
 *   amount before it completes the order.
 * - Because a firewall can block webhooks, the plugin also asks Payvify for the
 *   invoice status when the customer returns and every 10 minutes from WP-Cron,
 *   for orders created in the last 48 hours.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'PAYVIFY_EDD_VERSION' ) ) {
	define( 'PAYVIFY_EDD_VERSION', '1.0.0' );
}
if ( ! defined( 'PAYVIFY_EDD_FILE' ) ) {
	define( 'PAYVIFY_EDD_FILE', __FILE__ );
}

if ( ! class_exists( 'Payvify_EDD_Rules' ) ) {

	/**
	 * Pure rules shared by checkout, the webhook and the status checks. Nothing in
	 * this class talks to WordPress, so it can be tested on its own.
	 */
	final class Payvify_EDD_Rules {

		const GATEWAY_ID       = 'payvify';
		const DEFAULT_API_BASE = 'https://payvify.io';
		const COINS_ANY        = 'any';
		const TITLE            = 'Pay with crypto';
		const DESCRIPTION      = "Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant's wallet.";

		/** Webhook timestamps further than this from the server clock are refused. */
		const TIMESTAMP_WINDOW_SECONDS = 900;

		/** Largest webhook body read, in bytes. */
		const MAX_WEBHOOK_BYTES = 262144;

		/** Orders in these statuses are still waiting for their payment. */
		const AWAITING_STATUSES = array( 'pending', 'processing', 'failed', 'abandoned' );

		/** Orders in these statuses are paid. */
		const PAID_STATUSES = array( 'complete', 'publish', 'completed' );

		/**
		 * An open invoice is reused only while it has more than this many seconds
		 * left; with less, the customer gets a new invoice with a full payment window.
		 */
		const REUSE_MARGIN_SECONDS = 120;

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
		 * @return array<string,string>
		 */
		public static function coin_options() {
			return array_merge(
				array( self::COINS_ANY => 'Customer chooses on the Payvify payment page (every coin enabled on your store)' ),
				self::rails()
			);
		}

		/**
		 * @param string $network Network key.
		 * @return string
		 */
		public static function network_name( $network ) {
			$names = array(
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
			return isset( $names[ $network ] ) ? $names[ $network ] : (string) $network;
		}

		/**
		 * @param mixed $value Setting value, e.g. "base:USDC".
		 * @return array{network:string,currency:string}|null Null for the customer-choice default.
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
		 * @param string $host Lowercase host.
		 * @return bool
		 */
		public static function is_local_test_host( $host ) {
			return in_array( $host, array( 'localhost', '127.0.0.1', '[::1]', 'host.docker.internal' ), true );
		}

		/**
		 * Normalises the Payvify URL: the default for an empty value, the cleaned URL
		 * when acceptable, "" when refused. Plain http only for local test hosts.
		 *
		 * @param mixed $url Raw value.
		 * @return string
		 */
		public static function normalize_api_base( $url ) {
			$url = is_string( $url ) ? trim( $url ) : '';
			if ( '' === $url ) {
				return self::DEFAULT_API_BASE;
			}
			$url   = rtrim( $url, '/' );
			$parts = parse_url( $url ); // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url -- pure helper.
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
		 * Constant-time check of X-Payvify-Signature against the raw body.
		 *
		 * @param string $raw_body Raw body.
		 * @param string $header   "sha256=<hex>".
		 * @param string $secret   The full whsec_ secret.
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
		 * @param mixed $value ISO 8601 text, or Unix seconds or milliseconds.
		 * @return int|null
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
		 * @param mixed $value Raw timestamp.
		 * @param int   $now   Current Unix time.
		 * @return bool
		 */
		public static function timestamp_is_fresh( $value, $now ) {
			$time = self::parse_timestamp( $value );
			return null !== $time && abs( (int) $now - $time ) <= self::TIMESTAMP_WINDOW_SECONDS;
		}

		/**
		 * Keeps only well-formed invoice fields from a webhook body or a GET answer.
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
		 * @param int $cents Amount in cents.
		 * @return string "12.34"
		 */
		public static function format_cents( $cents ) {
			$cents = (int) $cents;
			$sign  = $cents < 0 ? '-' : '';
			$cents = abs( $cents );
			return $sign . intdiv( $cents, 100 ) . '.' . str_pad( (string) ( $cents % 100 ), 2, '0', STR_PAD_LEFT );
		}

		/**
		 * requested_amount with amount_currency when present, else base_amount in
		 * USD, against the order total in the invoice currency, tolerance 0.01.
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
		 * @param string   $status     Invoice status.
		 * @param int|null $expires_at Unix expiry.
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
		 * @param string $order_ref  Order number.
		 * @param string $store_name Store name.
		 * @return string At most 240 characters.
		 */
		public static function invoice_description( $order_ref, $store_name ) {
			$text = sprintf( 'Order #%s at %s', $order_ref, '' !== trim( (string) $store_name ) ? trim( (string) $store_name ) : 'our store' );
			return function_exists( 'mb_substr' ) ? mb_substr( $text, 0, 240 ) : substr( $text, 0, 240 );
		}

		/**
		 * @param string $text Text to log.
		 * @return string
		 */
		public static function redact( $text ) {
			return (string) preg_replace( '/(pvf_live_|whsec_)[A-Za-z0-9]+/', '$1[redacted]', (string) $text );
		}
	}
}

if ( ! class_exists( 'Payvify_EDD_Api' ) ) {

	/**
	 * Minimal client for the Payvify API.
	 */
	final class Payvify_EDD_Api {

		/** @var string */
		private $base;

		/** @var string */
		private $key;

		/**
		 * @param string $base Normalised Payvify URL.
		 * @param string $key  API key.
		 */
		public function __construct( $base, $key = '' ) {
			$this->base = (string) $base;
			$this->key  = (string) $key;
		}

		/**
		 * @param array $payload Invoice fields.
		 * @param int   $timeout Seconds.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		public function create_invoice( array $payload, $timeout = 20 ) {
			return $this->request( 'POST', '/api/v1/invoices', $payload, $timeout, true );
		}

		/**
		 * @param string $invoice_id Invoice id.
		 * @param int    $timeout    Seconds.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		public function get_invoice( $invoice_id, $timeout = 10 ) {
			return $this->request( 'GET', '/api/v1/invoices/' . rawurlencode( (string) $invoice_id ), null, $timeout, false );
		}

		/**
		 * @param int $timeout Seconds.
		 * @return array{ok:bool,status:int,body:array|null,error:string}
		 */
		public function test_connection( $timeout = 15 ) {
			return $this->request( 'POST', '/api/v1/invoices', new stdClass(), $timeout, true );
		}

		/**
		 * @param string            $method  HTTP method.
		 * @param string            $path    Path.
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
				'user-agent'  => 'Payvify-EasyDigitalDownloads/' . PAYVIFY_EDD_VERSION,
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

if ( ! class_exists( 'Payvify_EDD_Gateway' ) ) {

	/**
	 * The Payvify gateway for Easy Digital Downloads 3.x.
	 */
	final class Payvify_EDD_Gateway {

		const CRON_HOOK     = 'payvify_edd_poll_invoices';
		const CRON_INTERVAL = 'payvify_edd_ten_minutes';
		const AJAX_ACTION   = 'payvify_edd_test_connection';
		const LISTENER      = 'payvify';
		const POLL_BATCH    = 20;
		const POLL_WINDOW   = 172800;
		const POLL_BUDGET   = 25;

		/** @var Payvify_EDD_Api|null Overridable for tests. */
		public static $api_client = null;

		/** @var int|null Overridable clock for tests. */
		public static $now = null;

		/**
		 * Registers every hook. Called once when the file loads.
		 */
		public static function boot() {
			add_filter( 'edd_payment_gateways', array( __CLASS__, 'register_gateway' ) );
			add_filter( 'edd_enabled_payment_gateways', array( __CLASS__, 'filter_enabled_gateways' ), 20 );
			add_filter( 'edd_is_gateway_active', array( __CLASS__, 'filter_gateway_active' ), 20, 2 );
			add_filter( 'edd_is_gateway_setup_' . Payvify_EDD_Rules::GATEWAY_ID, array( __CLASS__, 'is_configured' ) );
			add_filter( 'edd_gateway_settings_url_' . Payvify_EDD_Rules::GATEWAY_ID, array( __CLASS__, 'settings_url' ) );
			add_filter( 'edd_settings_sections_gateways', array( __CLASS__, 'settings_section' ) );
			add_filter( 'edd_settings_gateways', array( __CLASS__, 'settings' ) );
			add_filter( 'edd_settings_gateways-payvify_sanitize', array( __CLASS__, 'sanitize_settings' ) );
			add_filter( 'edd_after_setting_output', array( __CLASS__, 'hide_saved_secrets' ), 10, 2 );
			add_action( 'edd_payvify_test_connection', array( __CLASS__, 'render_test_connection' ) );
			add_action( 'edd_' . Payvify_EDD_Rules::GATEWAY_ID . '_cc_form', array( __CLASS__, 'checkout_form' ) );
			add_action( 'edd_gateway_' . Payvify_EDD_Rules::GATEWAY_ID, array( __CLASS__, 'process_purchase' ) );
			add_action( 'init', array( __CLASS__, 'maybe_handle_webhook' ) );
			add_action( 'init', array( __CLASS__, 'ensure_cron' ) );
			add_action( 'template_redirect', array( __CLASS__, 'check_on_return' ), 5 );
			add_filter( 'edd_payment_confirm_' . Payvify_EDD_Rules::GATEWAY_ID, array( __CLASS__, 'confirmation_content' ) );
			add_action( 'edd_view_order_details_payment_meta_after', array( __CLASS__, 'admin_order_details' ) );
			add_action( 'wp_ajax_' . self::AJAX_ACTION, array( __CLASS__, 'ajax_test_connection' ) );
			add_action( 'admin_notices', array( __CLASS__, 'admin_notices' ) );
			add_action( self::CRON_HOOK, array( __CLASS__, 'run_poll' ) );
			add_filter( 'plugin_action_links_' . plugin_basename( PAYVIFY_EDD_FILE ), array( __CLASS__, 'plugin_action_links' ) );
		}

		/* ----------------------------------------------------------------- */
		/* Settings                                                           */
		/* ----------------------------------------------------------------- */

		/**
		 * @param string $key     Setting id.
		 * @param mixed  $default Default.
		 * @return mixed
		 */
		public static function option( $key, $default = '' ) {
			return function_exists( 'edd_get_option' ) ? edd_get_option( $key, $default ) : $default;
		}

		/** @return string */
		public static function api_key() {
			return trim( (string) self::option( 'payvify_api_key', '' ) );
		}

		/** @return string */
		public static function webhook_secret() {
			return trim( (string) self::option( 'payvify_webhook_secret', '' ) );
		}

		/** @return string */
		public static function api_base() {
			return Payvify_EDD_Rules::normalize_api_base( (string) self::option( 'payvify_api_base', Payvify_EDD_Rules::DEFAULT_API_BASE ) );
		}

		/** @return string */
		public static function coins() {
			return Payvify_EDD_Rules::sanitize_coins( self::option( 'payvify_coins', Payvify_EDD_Rules::COINS_ANY ) );
		}

		/** @return bool */
		public static function debug_enabled() {
			return (bool) self::option( 'payvify_debug', false );
		}

		/** @return string */
		public static function checkout_label() {
			$label = trim( (string) self::option( 'payvify_checkout_label', '' ) );
			return '' !== $label ? $label : Payvify_EDD_Rules::TITLE;
		}

		/** @return string */
		public static function description() {
			$text = trim( (string) self::option( 'payvify_description', '' ) );
			return '' !== $text ? $text : Payvify_EDD_Rules::DESCRIPTION;
		}

		/** @return int */
		public static function now() {
			return null !== self::$now ? (int) self::$now : time();
		}

		/**
		 * Key, secret and URL are present and well formed.
		 *
		 * @return bool
		 */
		public static function is_configured() {
			return Payvify_EDD_Rules::is_valid_api_key( self::api_key() )
				&& Payvify_EDD_Rules::is_valid_webhook_secret( self::webhook_secret() )
				&& '' !== self::api_base();
		}

		/**
		 * Configured and the store sells in USD or EUR.
		 *
		 * @return bool
		 */
		public static function can_accept_payments() {
			$currency = function_exists( 'edd_get_currency' ) ? edd_get_currency() : '';
			return self::is_configured() && Payvify_EDD_Rules::is_supported_currency( $currency );
		}

		/** @return string */
		public static function webhook_url() {
			return add_query_arg( 'edd-listener', self::LISTENER, home_url( 'index.php' ) );
		}

		/**
		 * @return string
		 */
		public static function settings_url() {
			return admin_url( 'edit.php?post_type=download&page=edd-settings&tab=gateways&section=' . Payvify_EDD_Rules::GATEWAY_ID );
		}

		/**
		 * @param array $gateways Registered gateways.
		 * @return array
		 */
		public static function register_gateway( $gateways ) {
			$gateways[ Payvify_EDD_Rules::GATEWAY_ID ] = array(
				'admin_label'    => __( 'Payvify (crypto)', 'payvify-edd' ),
				'checkout_label' => self::checkout_label(),
				'supports'       => array(),
				'icons'          => array(),
			);
			return $gateways;
		}

		/**
		 * True on the storefront and its AJAX calls, where the gateway is offered.
		 *
		 * @return bool
		 */
		private static function is_storefront() {
			return ! is_admin() || ( function_exists( 'wp_doing_ajax' ) && wp_doing_ajax() );
		}

		/**
		 * Hides the gateway at checkout when it cannot take payments.
		 *
		 * @param array $gateways Enabled gateways.
		 * @return array
		 */
		public static function filter_enabled_gateways( $gateways ) {
			if ( is_array( $gateways ) && isset( $gateways[ Payvify_EDD_Rules::GATEWAY_ID ] ) && self::is_storefront() && ! self::can_accept_payments() ) {
				unset( $gateways[ Payvify_EDD_Rules::GATEWAY_ID ] );
			}
			return $gateways;
		}

		/**
		 * @param bool   $active  Whether the gateway is active.
		 * @param string $gateway Gateway id.
		 * @return bool
		 */
		public static function filter_gateway_active( $active, $gateway ) {
			if ( $active && Payvify_EDD_Rules::GATEWAY_ID === $gateway && self::is_storefront() && ! self::can_accept_payments() ) {
				return false;
			}
			return $active;
		}

		/**
		 * @param array $sections Gateway setting sections.
		 * @return array
		 */
		public static function settings_section( $sections ) {
			$sections[ Payvify_EDD_Rules::GATEWAY_ID ] = __( 'Payvify', 'payvify-edd' );
			return $sections;
		}

		/**
		 * Downloads > Settings > Payments > Payvify.
		 *
		 * @param array $settings Gateway settings by section.
		 * @return array
		 */
		public static function settings( $settings ) {
			$currency = function_exists( 'edd_get_currency' ) ? strtoupper( (string) edd_get_currency() ) : '';
			$active   = function_exists( 'edd_get_option' ) ? (array) edd_get_option( 'gateways', array() ) : array();
			$enabled  = ! empty( $active[ Payvify_EDD_Rules::GATEWAY_ID ] );
			$general  = admin_url( 'edit.php?post_type=download&page=edd-settings&tab=gateways&section=main' );

			$status = $enabled
				? __( 'Payvify is turned on in Active Gateways.', 'payvify-edd' )
				: sprintf(
					/* translators: %s: link to the general payment settings */
					__( 'Payvify is off. Turn it on under %s > Active Gateways after saving the settings below.', 'payvify-edd' ),
					'<a href="' . esc_url( $general ) . '">' . esc_html__( 'Payments > General', 'payvify-edd' ) . '</a>'
				);
			if ( '' !== $currency && ! Payvify_EDD_Rules::is_supported_currency( $currency ) ) {
				$status .= ' <strong>' . esc_html(
					sprintf(
						/* translators: %s: store currency */
						__( 'Your store currency is %s, so Payvify is hidden at checkout: Payvify accepts prices in US dollars (USD) or euros (EUR) only.', 'payvify-edd' ),
						$currency
					)
				) . '</strong>';
			}
			$status .= ' ' . esc_html__( 'Payvify has no separate test mode: payments made while the store is in test mode are real payments.', 'payvify-edd' );

			$settings[ Payvify_EDD_Rules::GATEWAY_ID ] = array(
				'payvify_header'          => array(
					'id'   => 'payvify_header',
					'name' => '<strong>' . esc_html__( 'Payvify crypto payments', 'payvify-edd' ) . '</strong>',
					'type' => 'header',
				),
				'payvify_status'          => array(
					'id'   => 'payvify_status',
					'name' => __( 'Status', 'payvify-edd' ),
					'type' => 'descriptive_text',
					'desc' => $status,
				),
				'payvify_checkout_label'  => array(
					'id'   => 'payvify_checkout_label',
					'name' => __( 'Title shown at checkout', 'payvify-edd' ),
					'type' => 'text',
					'std'  => Payvify_EDD_Rules::TITLE,
					'size' => 'regular',
				),
				'payvify_description'     => array(
					'id'   => 'payvify_description',
					'name' => __( 'Description', 'payvify-edd' ),
					'type' => 'textarea',
					'std'  => Payvify_EDD_Rules::DESCRIPTION,
					'desc' => __( 'Shown at checkout when the customer selects Payvify.', 'payvify-edd' ),
				),
				'payvify_api_key'         => array(
					'id'   => 'payvify_api_key',
					'name' => __( 'API key', 'payvify-edd' ),
					'type' => 'password',
					'size' => 'regular',
					'desc' => __( 'Starts with pvf_live_. In your Payvify dashboard open Developers, click Reveal key and copy it.', 'payvify-edd' ),
				),
				'payvify_webhook_secret'  => array(
					'id'   => 'payvify_webhook_secret',
					'name' => __( 'Webhook secret', 'payvify-edd' ),
					'type' => 'password',
					'size' => 'regular',
					'desc' => __( 'Starts with whsec_. In your Payvify dashboard open Developers, click Reveal webhook secret and copy it.', 'payvify-edd' ),
				),
				'payvify_coins'           => array(
					'id'      => 'payvify_coins',
					'name'    => __( 'Coins offered', 'payvify-edd' ),
					'type'    => 'select',
					'options' => Payvify_EDD_Rules::coin_options(),
					'std'     => Payvify_EDD_Rules::COINS_ANY,
					'desc'    => __( 'Recommended: let the customer choose on the Payvify payment page among every coin you have a payout address for.', 'payvify-edd' ),
				),
				'payvify_api_base'        => array(
					'id'   => 'payvify_api_base',
					'name' => __( 'Payvify URL', 'payvify-edd' ),
					'type' => 'text',
					'std'  => Payvify_EDD_Rules::DEFAULT_API_BASE,
					'size' => 'regular',
					'desc' => __( 'Leave this as https://payvify.io.', 'payvify-edd' ),
				),
				'payvify_webhook_url'     => array(
					'id'   => 'payvify_webhook_url',
					'name' => __( 'Webhook URL', 'payvify-edd' ),
					'type' => 'descriptive_text',
					'desc' => '<code style="user-select:all;word-break:break-all;">' . esc_html( self::webhook_url() ) . '</code><br>' . esc_html__( 'Sent to Payvify with every invoice, so there is nothing to paste anywhere. It is shown so you can allow it in a firewall or Cloudflare rule (POST requests from Payvify must reach it without a redirect or a challenge page).', 'payvify-edd' ),
				),
				'payvify_test_connection' => array(
					'id'   => 'payvify_test_connection',
					'name' => __( 'Test connection', 'payvify-edd' ),
					'type' => 'hook',
				),
				'payvify_debug'           => array(
					'id'   => 'payvify_debug',
					'name' => __( 'Debug log', 'payvify-edd' ),
					'type' => 'checkbox',
					'desc' => __( 'Write Payvify details to the Easy Digital Downloads debug log (Downloads > Tools > Debug Log). The API key and webhook secret are never written. Errors are always recorded under Payment Errors.', 'payvify-edd' ),
				),
			);
			return $settings;
		}

		/**
		 * The saved key and secret are never printed: the fields render empty, and
		 * an empty submission keeps the saved value (see sanitize_settings()).
		 *
		 * @param string $html Field HTML.
		 * @param array  $args Field definition.
		 * @return string
		 */
		public static function hide_saved_secrets( $html, $args ) {
			$id = is_array( $args ) && isset( $args['id'] ) ? $args['id'] : '';
			if ( ! in_array( $id, array( 'payvify_api_key', 'payvify_webhook_secret' ), true ) ) {
				return $html;
			}
			$saved       = '' !== trim( (string) self::option( $id, '' ) );
			$placeholder = $saved ? __( 'Saved. Leave empty to keep it, or paste a new one.', 'payvify-edd' ) : ( 'payvify_api_key' === $id ? 'pvf_live_...' : 'whsec_...' );
			$out         = '<input type="password" class="regular-text" autocomplete="off" id="edd_settings[' . esc_attr( $id ) . ']" name="edd_settings[' . esc_attr( $id ) . ']" value="" placeholder="' . esc_attr( $placeholder ) . '"/>';
			if ( ! empty( $args['desc'] ) ) {
				$out .= '<p class="description">' . wp_kses_post( $args['desc'] ) . '</p>';
			}
			return $out;
		}

		/**
		 * Validates the Payvify section before Easy Digital Downloads stores it.
		 *
		 * @param array $input Posted settings of the section.
		 * @return array
		 */
		public static function sanitize_settings( $input ) {
			if ( ! is_array( $input ) ) {
				return $input;
			}
			$checks = array(
				'payvify_api_key'        => array( 'Payvify_EDD_Rules', 'is_valid_api_key', __( 'The Payvify API key was not saved: it must be pvf_live_ followed by 48 characters (0-9 and a-f).', 'payvify-edd' ) ),
				'payvify_webhook_secret' => array( 'Payvify_EDD_Rules', 'is_valid_webhook_secret', __( 'The Payvify webhook secret was not saved: it must be whsec_ followed by 48 characters (0-9 and a-f).', 'payvify-edd' ) ),
			);
			foreach ( $checks as $key => $check ) {
				if ( ! array_key_exists( $key, $input ) ) {
					continue;
				}
				$value = trim( (string) wp_unslash( $input[ $key ] ) );
				$saved = trim( (string) self::option( $key, '' ) );
				if ( '' === $value ) {
					$input[ $key ] = $saved;
				} elseif ( ! call_user_func( array( $check[0], $check[1] ), $value ) ) {
					self::settings_error( $key, $check[2] );
					$input[ $key ] = $saved;
				} else {
					$input[ $key ] = $value;
				}
			}
			if ( array_key_exists( 'payvify_api_base', $input ) ) {
				$normalized = Payvify_EDD_Rules::normalize_api_base( (string) wp_unslash( $input['payvify_api_base'] ) );
				if ( '' === $normalized ) {
					self::settings_error( 'payvify_api_base', __( 'The Payvify URL was not saved: it must start with https:// (for example https://payvify.io).', 'payvify-edd' ) );
					$normalized = self::api_base();
				}
				$input['payvify_api_base'] = $normalized;
			}
			if ( array_key_exists( 'payvify_coins', $input ) ) {
				$input['payvify_coins'] = Payvify_EDD_Rules::sanitize_coins( (string) wp_unslash( $input['payvify_coins'] ) );
			}
			return $input;
		}

		/**
		 * @param string $key     Setting id.
		 * @param string $message Error.
		 */
		private static function settings_error( $key, $message ) {
			if ( function_exists( 'add_settings_error' ) ) {
				add_settings_error( 'edd-notices', 'payvify-' . $key, $message, 'error' );
			}
		}

		/**
		 * Test connection button (rendered by the "hook" setting type).
		 */
		public static function render_test_connection() {
			$nonce    = wp_create_nonce( self::AJAX_ACTION );
			$fallback = __( 'Payvify could not be reached.', 'payvify-edd' );
			?>
			<button type="button" class="button" id="payvify-test-connection" data-nonce="<?php echo esc_attr( $nonce ); ?>"><?php esc_html_e( 'Test connection', 'payvify-edd' ); ?></button>
			<span id="payvify-test-connection-result" role="status" aria-live="polite" style="margin-left:8px;"></span>
			<p class="description"><?php esc_html_e( 'Checks the API key and Payvify URL typed above, saved or not. Nothing is charged and no invoice is created.', 'payvify-edd' ); ?></p>
			<script>
			( function () {
				var button = document.getElementById( 'payvify-test-connection' );
				var output = document.getElementById( 'payvify-test-connection-result' );
				if ( ! button || ! output || ! window.fetch || ! window.FormData ) {
					return;
				}
				button.addEventListener( 'click', function () {
					var key = document.getElementById( 'edd_settings[payvify_api_key]' );
					var base = document.getElementById( 'edd_settings[payvify_api_base]' );
					var body = new FormData();
					body.append( 'action', <?php echo wp_json_encode( self::AJAX_ACTION ); ?> );
					body.append( 'nonce', button.getAttribute( 'data-nonce' ) || '' );
					body.append( 'api_key', key ? key.value : '' );
					body.append( 'api_base_url', base ? base.value : '' );
					button.disabled = true;
					output.style.color = '';
					output.textContent = <?php echo wp_json_encode( __( 'Checking...', 'payvify-edd' ) ); ?>;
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
		 * admin-ajax: Test connection (nonce, manage_shop_settings, 10 per minute).
		 */
		public static function ajax_test_connection() {
			if ( ! check_ajax_referer( self::AJAX_ACTION, 'nonce', false ) ) {
				wp_send_json_error( array( 'message' => __( 'This page has expired. Reload it and try again.', 'payvify-edd' ) ), 403 );
			}
			if ( ! current_user_can( 'manage_shop_settings' ) ) {
				wp_send_json_error( array( 'message' => __( 'You are not allowed to change payment settings.', 'payvify-edd' ) ), 403 );
			}
			$counter = 'payvify_edd_test_' . get_current_user_id();
			$count   = (int) get_transient( $counter );
			if ( $count >= 10 ) {
				wp_send_json_error( array( 'message' => __( 'Too many tests in a minute. Wait a minute and try again.', 'payvify-edd' ) ), 429 );
			}
			set_transient( $counter, $count + 1, 60 );

			$key  = isset( $_POST['api_key'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['api_key'] ) ) ) : '';
			$base = isset( $_POST['api_base_url'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['api_base_url'] ) ) ) : '';
			$key  = '' !== $key ? $key : self::api_key();
			$base = Payvify_EDD_Rules::normalize_api_base( '' !== $base ? $base : self::api_base() );
			if ( '' === $base ) {
				wp_send_json_error( array( 'message' => __( 'The Payvify URL must start with https:// (for example https://payvify.io).', 'payvify-edd' ) ) );
			}
			if ( ! Payvify_EDD_Rules::is_valid_api_key( $key ) ) {
				wp_send_json_error( array( 'message' => __( 'The API key must be pvf_live_ followed by 48 characters (0-9 and a-f). Copy it again from Dashboard > Developers.', 'payvify-edd' ) ) );
			}
			$result = ( new Payvify_EDD_Api( $base, $key ) )->test_connection();
			self::log( 'Test connection answered HTTP ' . $result['status'] );
			$message = self::test_connection_message( $result['status'] );
			if ( 400 === $result['status'] ) {
				wp_send_json_success( array( 'message' => $message ) );
			}
			wp_send_json_error( array( 'message' => $message ) );
		}

		/**
		 * @param int $status HTTP status, 0 when not reached.
		 * @return string
		 */
		public static function test_connection_message( $status ) {
			switch ( (int) $status ) {
				case 400:
					return __( 'Connected. Payvify accepted the API key.', 'payvify-edd' );
				case 401:
					return __( 'Payvify refused the API key. Copy it again from Dashboard > Developers.', 'payvify-edd' );
				case 403:
					return __( 'The Payvify account is suspended. Contact Payvify support.', 'payvify-edd' );
				default:
					return __( 'Payvify could not be reached. Check the Payvify URL and that this server can make outgoing HTTPS requests.', 'payvify-edd' );
			}
		}

		/**
		 * Warns shop managers when Payvify is turned on but cannot take payments.
		 */
		public static function admin_notices() {
			if ( ! current_user_can( 'manage_shop_settings' ) || ! function_exists( 'edd_get_option' ) ) {
				return;
			}
			$active = (array) edd_get_option( 'gateways', array() );
			if ( empty( $active[ Payvify_EDD_Rules::GATEWAY_ID ] ) ) {
				return;
			}
			$currency = function_exists( 'edd_get_currency' ) ? strtoupper( (string) edd_get_currency() ) : '';
			if ( ! Payvify_EDD_Rules::is_supported_currency( $currency ) ) {
				echo '<div class="notice notice-warning"><p>' . esc_html(
					sprintf(
						/* translators: %s: store currency */
						__( 'Payvify is hidden at checkout because your store currency is %s. Payvify accepts prices in US dollars (USD) or euros (EUR). Change it under Downloads > Settings > General > Currency, or turn Payvify off.', 'payvify-edd' ),
						$currency
					)
				) . '</p></div>';
			}
			if ( ! self::is_configured() ) {
				echo '<div class="notice notice-warning"><p>' . esc_html__( 'Payvify is turned on but cannot take payments yet: add your API key and webhook secret from Dashboard > Developers on payvify.io.', 'payvify-edd' ) . ' <a href="' . esc_url( self::settings_url() ) . '">' . esc_html__( 'Open the Payvify settings', 'payvify-edd' ) . '</a></p></div>';
			}
		}

		/**
		 * @param array $links Plugin action links.
		 * @return array
		 */
		public static function plugin_action_links( $links ) {
			array_unshift( $links, '<a href="' . esc_url( self::settings_url() ) . '">' . esc_html__( 'Settings', 'payvify-edd' ) . '</a>' );
			return $links;
		}

		/* ----------------------------------------------------------------- */
		/* Logging, locks, order helpers                                      */
		/* ----------------------------------------------------------------- */

		/**
		 * Debug lines only when "Debug log" is on; errors always (Payment Errors).
		 *
		 * @param string $message Text.
		 * @param bool   $error   Record as a gateway error.
		 * @param int    $order_id Related order.
		 */
		public static function log( $message, $error = false, $order_id = 0 ) {
			$message = Payvify_EDD_Rules::redact( $message );
			if ( $error && function_exists( 'edd_record_gateway_error' ) ) {
				edd_record_gateway_error( 'Payvify', $message, (int) $order_id );
			}
			if ( ( $error || self::debug_enabled() ) && function_exists( 'edd_debug_log' ) ) {
				edd_debug_log( '[Payvify] ' . $message, true );
			}
		}

		/**
		 * Atomic options-table lock (INSERT IGNORE), so two requests cannot complete
		 * the same order.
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
			$option = 'payvify_edd_lock_' . $name;
			$now    = time();
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$inserted = $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $option, (string) ( $now + $ttl ) ) );
			if ( $inserted ) {
				return true;
			}
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$current = $wpdb->get_var( $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $option ) );
			if ( null !== $current && (int) $current < $now ) {
				// phpcs:ignore WordPress.DB.DirectDatabaseQuery
				return (bool) $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->options} SET option_value = %s WHERE option_name = %s AND option_value = %s", (string) ( $now + $ttl ), $option, $current ) );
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
				$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s", 'payvify_edd_lock_' . $name ) );
			}
		}

		/**
		 * @param int $order_id Order id.
		 * @return object|null EDD\Orders\Order
		 */
		public static function get_order( $order_id ) {
			if ( ! function_exists( 'edd_get_order' ) || (int) $order_id <= 0 ) {
				return null;
			}
			$order = edd_get_order( (int) $order_id );
			return is_object( $order ) && ! empty( $order->id ) ? $order : null;
		}

		/**
		 * @param int    $order_id Order id.
		 * @param string $key      Meta key.
		 * @return mixed
		 */
		public static function meta( $order_id, $key ) {
			return function_exists( 'edd_get_order_meta' ) ? edd_get_order_meta( (int) $order_id, $key, true ) : '';
		}

		/**
		 * @param int    $order_id Order id.
		 * @param string $key      Meta key.
		 * @param mixed  $value    Value.
		 */
		public static function set_meta( $order_id, $key, $value ) {
			if ( function_exists( 'edd_update_order_meta' ) ) {
				edd_update_order_meta( (int) $order_id, $key, $value );
			}
		}

		/**
		 * @param int    $order_id Order id.
		 * @param string $text     Note text.
		 */
		public static function note( $order_id, $text ) {
			if ( function_exists( 'edd_insert_payment_note' ) ) {
				edd_insert_payment_note( (int) $order_id, $text );
			}
		}

		/**
		 * Adds a note once per key.
		 *
		 * @param int    $order_id Order id.
		 * @param string $key      Dedupe key.
		 * @param string $text     Note text.
		 */
		private static function note_once( $order_id, $key, $text ) {
			$done = self::meta( $order_id, '_payvify_notes_done' );
			$done = is_array( $done ) ? $done : array();
			if ( in_array( $key, $done, true ) ) {
				return;
			}
			$done[] = $key;
			self::set_meta( $order_id, '_payvify_notes_done', array_slice( $done, -50 ) );
			self::note( $order_id, $text );
		}

		/**
		 * @param object $order Order.
		 * @return bool
		 */
		private static function is_awaiting( $order ) {
			return in_array( (string) $order->status, Payvify_EDD_Rules::AWAITING_STATUSES, true );
		}

		/**
		 * @param object $order Order.
		 * @return bool
		 */
		private static function is_paid( $order ) {
			return in_array( (string) $order->status, Payvify_EDD_Rules::PAID_STATUSES, true );
		}

		/**
		 * @return Payvify_EDD_Api
		 */
		public static function api() {
			if ( self::$api_client instanceof Payvify_EDD_Api ) {
				return self::$api_client;
			}
			return new Payvify_EDD_Api( self::api_base(), self::api_key() );
		}

		/* ----------------------------------------------------------------- */
		/* Checkout                                                           */
		/* ----------------------------------------------------------------- */

		/**
		 * Replaces the card form with the description.
		 */
		public static function checkout_form() {
			echo '<div class="payvify-edd-description"><p>' . esc_html( self::description() ) . '</p></div>';
		}

		/**
		 * edd_gateway_payvify: records the pending order, creates the invoice and
		 * redirects the customer to the Payvify payment page.
		 *
		 * @param array $purchase_data Purchase data from Easy Digital Downloads.
		 */
		public static function process_purchase( $purchase_data ) {
			if ( ! is_array( $purchase_data ) || empty( $purchase_data['gateway_nonce'] ) || ! wp_verify_nonce( $purchase_data['gateway_nonce'], 'edd-gateway' ) ) {
				wp_die( esc_html__( 'Nonce verification has failed', 'payvify-edd' ), esc_html__( 'Error', 'payvify-edd' ), array( 'response' => 403 ) );
			}
			$result = self::start_payment( $purchase_data );
			if ( '' !== $result['redirect'] ) {
				wp_redirect( $result['redirect'] ); // phpcs:ignore WordPress.Security.SafeRedirect.wp_redirect_wp_redirect -- the Payvify payment page is on another host.
				exit;
			}
			if ( '' !== $result['message'] && function_exists( 'edd_set_error' ) ) {
				edd_set_error( 'payvify_error', $result['message'] );
			}
			edd_send_back_to_checkout( '?payment-mode=' . Payvify_EDD_Rules::GATEWAY_ID );
		}

		/**
		 * Everything process_purchase() does except the redirect, so it can be tested.
		 *
		 * @param array $purchase_data Purchase data.
		 * @return array{redirect:string,message:string,order_id:int}
		 */
		public static function start_payment( array $purchase_data ) {
			$failed   = __( 'We could not start the crypto payment. Please try again or choose another payment method.', 'payvify-edd' );
			$currency = strtoupper( function_exists( 'edd_get_currency' ) ? (string) edd_get_currency() : '' );
			if ( ! Payvify_EDD_Rules::is_supported_currency( $currency ) ) {
				self::log( 'Checkout refused: the store currency is ' . $currency . '; Payvify accepts USD or EUR only.', true );
				return array( 'redirect' => '', 'message' => $failed, 'order_id' => 0 );
			}
			if ( ! self::is_configured() ) {
				self::log( 'Checkout refused: the API key, webhook secret or Payvify URL is missing or invalid.', true );
				return array( 'redirect' => '', 'message' => $failed, 'order_id' => 0 );
			}

			$payment_data = array(
				'price'        => isset( $purchase_data['price'] ) ? $purchase_data['price'] : 0,
				'user_email'   => isset( $purchase_data['user_email'] ) ? $purchase_data['user_email'] : '',
				'purchase_key' => isset( $purchase_data['purchase_key'] ) ? $purchase_data['purchase_key'] : '',
				'currency'     => $currency,
				'downloads'    => isset( $purchase_data['downloads'] ) ? $purchase_data['downloads'] : array(),
				'user_info'    => isset( $purchase_data['user_info'] ) ? $purchase_data['user_info'] : array(),
				'cart_details' => isset( $purchase_data['cart_details'] ) ? $purchase_data['cart_details'] : array(),
				'gateway'      => Payvify_EDD_Rules::GATEWAY_ID,
				'status'       => 'pending',
			);
			if ( ! empty( $purchase_data['date'] ) ) {
				$payment_data['date'] = $purchase_data['date'];
			}

			$order_id = function_exists( 'edd_build_order' ) ? edd_build_order( $payment_data ) : edd_insert_payment( $payment_data );
			if ( ! $order_id ) {
				self::log( 'The pending order could not be recorded before sending the customer to Payvify.', true );
				return array( 'redirect' => '', 'message' => $failed, 'order_id' => 0 );
			}
			// Easy Digital Downloads 3.7.2+: an order whose discount is no longer available is refused (it sets its own message).
			if ( class_exists( '\EDD\Discounts\OrderValidation' ) && method_exists( '\EDD\Discounts\OrderValidation', 'refuse_unclaimed' ) ) {
				$refusal = \EDD\Discounts\OrderValidation::refuse_unclaimed( $order_id );
				if ( '' !== $refusal ) {
					return array( 'redirect' => '', 'message' => '', 'order_id' => (int) $order_id );
				}
			}
			if ( function_exists( 'EDD' ) && isset( EDD()->session ) && EDD()->session ) {
				EDD()->session->set( 'edd_resume_payment', $order_id );
			}

			$order = self::get_order( $order_id );
			if ( ! $order ) {
				return array( 'redirect' => '', 'message' => $failed, 'order_id' => (int) $order_id );
			}
			$url = self::invoice_url_for_order( $order );
			if ( '' === $url ) {
				return array( 'redirect' => '', 'message' => $failed, 'order_id' => (int) $order_id );
			}
			return array( 'redirect' => $url, 'message' => '', 'order_id' => (int) $order_id );
		}

		/**
		 * Reuses an invoice that can still be paid or creates a new one. Returns the
		 * URL to send the customer to ("" on failure).
		 *
		 * @param object $order EDD order.
		 * @return string
		 */
		public static function invoice_url_for_order( $order ) {
			$order_id = (int) $order->id;
			$currency = strtoupper( (string) $order->currency );
			$amount   = round( (float) $order->total, 2 );
			if ( ! Payvify_EDD_Rules::is_supported_currency( $currency ) || $amount <= 0 ) {
				self::log( 'Order ' . $order_id . ': cannot pay ' . $amount . ' ' . $currency . ' with Payvify.', true, $order_id );
				return '';
			}

			$reuse = self::reusable_invoice( $order, $amount, $currency );
			if ( 'paid' === $reuse ) {
				return self::return_url( $order );
			}
			if ( '' !== $reuse ) {
				self::log( 'Order ' . $order_id . ': reusing open invoice ' . self::meta( $order_id, '_payvify_invoice_id' ) );
				return $reuse;
			}

			$previous = (string) self::meta( $order_id, '_payvify_invoice_id' );
			$payload  = self::invoice_payload( $order, $amount, $currency );
			if ( '' !== $previous ) {
				// A new invoice is wanted because the stored one cannot be used (expired,
				// about to expire or made for another total). Naming it makes this request
				// differ from the one that created it, so Payvify does not hand it back.
				$payload['metadata']['replaces_invoice'] = $previous;
			}
			$result  = self::api()->create_invoice( $payload );
			$body    = is_array( $result['body'] ) ? $result['body'] : array();
			$id      = isset( $body['invoice_id'] ) && is_string( $body['invoice_id'] ) ? $body['invoice_id'] : '';
			$url     = isset( $body['payment_url'] ) && is_string( $body['payment_url'] ) ? $body['payment_url'] : '';
			$scheme  = strtolower( (string) wp_parse_url( $url, PHP_URL_SCHEME ) );
			// 201: a new invoice. 200: Payvify handed back the invoice it already holds
			// open for this exact request (a repeated or concurrent request).
			if ( ! $result['ok'] || ! in_array( (int) $result['status'], array( 200, 201 ), true ) || ! preg_match( '/^inv_[A-Za-z0-9_]{1,64}$/', $id ) || ! in_array( $scheme, array( 'https', 'http' ), true ) ) {
				$detail = 'HTTP ' . $result['status'] . ( '' !== $result['error'] ? ' - ' . $result['error'] : '' );
				self::note( $order_id, sprintf( /* translators: %s: reason */ __( 'Payvify payment could not start: Payvify did not create the invoice (%s).', 'payvify-edd' ), Payvify_EDD_Rules::redact( $detail ) ) );
				self::log( 'Order ' . $order_id . ': Payvify did not create the invoice (' . $detail . ').', true, $order_id );
				return '';
			}
			$mismatch = Payvify_EDD_Rules::created_invoice_mismatch( $body, $payload );
			if ( '' !== $mismatch ) {
				$detail = 'Payvify answered with invoice ' . $id . ', which does not belong to this order (' . $mismatch . '). It was not used. Each shop must use its own Payvify store and API key (Dashboard > Developers on payvify.io)';
				self::note( $order_id, sprintf( /* translators: %s: reason */ __( 'Payvify payment could not start: %s.', 'payvify-edd' ), Payvify_EDD_Rules::redact( $detail ) ) );
				self::log( 'Order ' . $order_id . ': ' . $detail . '.', true, $order_id );
				return '';
			}

			$created = 201 === (int) $result['status'];
			if ( ! $created && $previous === $id ) {
				// The stored invoice itself came back: nothing new was created or changed.
				self::log( 'Order ' . $order_id . ': Payvify handed back the stored invoice ' . $id . ' (HTTP 200); the customer is sent to it.' );
				$stored = (string) self::meta( $order_id, '_payvify_payment_url' );
				return '' !== $stored ? $stored : $url;
			}

			if ( '' !== $previous && $previous !== $id ) {
				$list   = self::meta( $order_id, '_payvify_previous_invoices' );
				$list   = is_array( $list ) ? $list : array();
				$list[] = array(
					'id'       => $previous,
					'currency' => (string) self::meta( $order_id, '_payvify_amount_currency' ),
					'amount'   => (string) self::meta( $order_id, '_payvify_amount' ),
				);
				self::set_meta( $order_id, '_payvify_previous_invoices', array_slice( $list, -10 ) );
			}
			$amount_text = Payvify_EDD_Rules::format_cents( (int) round( $amount * 100 ) );
			self::set_meta( $order_id, '_payvify_invoice_id', $id );
			self::set_meta( $order_id, '_payvify_payment_url', esc_url_raw( $url ) );
			self::set_meta( $order_id, '_payvify_expires_at', isset( $body['expires_at'] ) && is_string( $body['expires_at'] ) ? substr( $body['expires_at'], 0, 40 ) : '' );
			self::set_meta( $order_id, '_payvify_amount_currency', $currency );
			self::set_meta( $order_id, '_payvify_amount', $amount_text );
			self::set_meta( $order_id, '_payvify_invoice_status', 'pending' );
			$coins  = Payvify_EDD_Rules::parse_coins( self::coins() );
			$choice = $coins ? $coins['currency'] . ' on ' . Payvify_EDD_Rules::network_name( $coins['network'] ) : __( 'customer chooses the coin', 'payvify-edd' );
			if ( $created ) {
				self::note(
					$order_id,
					sprintf(
						/* translators: 1: invoice id, 2: amount, 3: currency, 4: coin choice */
						__( 'Payvify invoice %1$s created for %2$s %3$s (%4$s). Waiting for the customer to pay on the Payvify payment page.', 'payvify-edd' ),
						$id,
						$amount_text,
						$currency,
						$choice
					)
				);
			} else {
				self::note(
					$order_id,
					sprintf(
						/* translators: 1: invoice id, 2: amount, 3: currency, 4: coin choice */
						__( 'Payvify invoice %1$s for %2$s %3$s (%4$s) was already open for this order and is used again. Waiting for the customer to pay on the Payvify payment page.', 'payvify-edd' ),
						$id,
						$amount_text,
						$currency,
						$choice
					)
				);
			}
			self::log( 'Order ' . $order_id . ': invoice ' . $id . ( $created ? ' created' : ' already open, used again' ) . ' (HTTP ' . $result['status'] . ').' );
			return $url;
		}

		/**
		 * The JSON body of POST /api/v1/invoices.
		 *
		 * @param object $order    EDD order.
		 * @param float  $amount   Total, 2 decimals.
		 * @param string $currency USD or EUR.
		 * @return array
		 */
		public static function invoice_payload( $order, $amount, $currency ) {
			$ref     = method_exists( $order, 'get_number' ) ? (string) $order->get_number() : (string) $order->id;
			$store   = wp_specialchars_decode( (string) get_bloginfo( 'name' ), ENT_QUOTES );
			$payload = array(
				'amount'          => (float) $amount,
				'amount_currency' => $currency,
				'order_id'        => (string) $order->id,
				'description'     => Payvify_EDD_Rules::invoice_description( $ref, $store ),
				'callback_url'    => self::webhook_url(),
				'success_url'     => self::return_url( $order ),
				'metadata'        => array(
					'platform'         => 'easy-digital-downloads',
					'platform_version' => defined( 'EDD_VERSION' ) ? (string) EDD_VERSION : '',
					'plugin_version'   => PAYVIFY_EDD_VERSION,
					'order_ref'        => $ref,
					'store_url'        => home_url( '/' ),
				),
			);
			$coins = Payvify_EDD_Rules::parse_coins( self::coins() );
			if ( $coins ) {
				$payload['network']  = $coins['network'];
				$payload['currency'] = $coins['currency'];
			}
			return $payload;
		}

		/**
		 * Confirmation page URL that identifies the order (receipt hash when the
		 * installed Easy Digital Downloads provides one).
		 *
		 * @param object $order EDD order.
		 * @return string
		 */
		public static function return_url( $order ) {
			$args = array(
				'payment-confirmation' => Payvify_EDD_Rules::GATEWAY_ID,
				'payment-id'           => (int) $order->id,
			);
			if ( method_exists( $order, 'get_receipt_hash' ) ) {
				$args['order'] = $order->get_receipt_hash();
				$args['id']    = (int) $order->id;
			}
			$page = function_exists( 'edd_get_confirmation_page_uri' ) ? edd_get_confirmation_page_uri() : edd_get_success_page_uri();
			return add_query_arg( $args, $page );
		}

		/**
		 * @param object $order    EDD order.
		 * @param float  $amount   Current total.
		 * @param string $currency Current currency.
		 * @return string Payment URL to reuse, "paid", or "".
		 */
		private static function reusable_invoice( $order, $amount, $currency ) {
			$order_id = (int) $order->id;
			$id       = (string) self::meta( $order_id, '_payvify_invoice_id' );
			$url      = (string) self::meta( $order_id, '_payvify_payment_url' );
			if ( '' === $id || '' === $url ) {
				return '';
			}
			if ( (string) self::meta( $order_id, '_payvify_amount' ) !== Payvify_EDD_Rules::format_cents( (int) round( $amount * 100 ) )
				|| (string) self::meta( $order_id, '_payvify_amount_currency' ) !== $currency ) {
				return '';
			}
			$expires = strtotime( (string) self::meta( $order_id, '_payvify_expires_at' ) );
			$expires = false === $expires ? null : $expires;
			$status  = '';
			$result  = Payvify_EDD_Rules::is_trusted_api_base( self::api_base() ) ? self::api()->get_invoice( $id, 8 ) : array( 'ok' => false );
			if ( $result['ok'] ) {
				$invoice = Payvify_EDD_Rules::normalize_invoice( $result['body'] );
				if ( $invoice['invoice_id'] === $id && ( '' === $invoice['order_id'] || $invoice['order_id'] === (string) $order_id ) ) {
					self::apply_invoice_state( $order_id, $invoice, 'checkout' );
					$fresh = self::get_order( $order_id );
					if ( $fresh && self::is_paid( $fresh ) ) {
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
			if ( '' === $status ) {
				// Payvify did not answer: rely on the stored expiry.
				$status = 'pending';
			}
			// Reused only with enough time left to pay; otherwise a new invoice with a
			// full payment window is created (a confirming one is always reused).
			return Payvify_EDD_Rules::is_open_invoice( $status, $expires, self::now() ) ? $url : '';
		}

		/**
		 * Currency of an invoice of this order, "" when it does not belong to it.
		 *
		 * @param int    $order_id   Order id.
		 * @param string $invoice_id Invoice id.
		 * @return string
		 */
		public static function invoice_currency_for( $order_id, $invoice_id ) {
			if ( '' === $invoice_id ) {
				return '';
			}
			if ( (string) self::meta( $order_id, '_payvify_invoice_id' ) === $invoice_id ) {
				$currency = (string) self::meta( $order_id, '_payvify_amount_currency' );
				return '' !== $currency ? $currency : 'USD';
			}
			$list = self::meta( $order_id, '_payvify_previous_invoices' );
			foreach ( is_array( $list ) ? $list : array() as $entry ) {
				if ( is_array( $entry ) && isset( $entry['id'] ) && $entry['id'] === $invoice_id ) {
					return ! empty( $entry['currency'] ) ? (string) $entry['currency'] : 'USD';
				}
			}
			return '';
		}

		/* ----------------------------------------------------------------- */
		/* Webhook                                                            */
		/* ----------------------------------------------------------------- */

		/**
		 * init: handles ?edd-listener=payvify.
		 */
		public static function maybe_handle_webhook() {
			if ( ! isset( $_GET['edd-listener'] ) || self::LISTENER !== strtolower( sanitize_key( wp_unslash( $_GET['edd-listener'] ) ) ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
				return;
			}
			$method = isset( $_SERVER['REQUEST_METHOD'] ) ? strtoupper( sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) ) : 'GET';
			if ( 'POST' !== $method ) {
				header( 'Allow: POST' );
				self::send_webhook_response( 405, 'This address accepts signed POST requests from Payvify only.' );
			}
			$raw       = file_get_contents( 'php://input', false, null, 0, Payvify_EDD_Rules::MAX_WEBHOOK_BYTES + 1 ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
			$signature = isset( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ) ? trim( wp_unslash( $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
			$result    = self::process_webhook( false === $raw ? '' : $raw, $signature, self::now() );
			self::send_webhook_response( $result[0], $result[1] );
		}

		/**
		 * @param int    $code    HTTP status.
		 * @param string $message Short message.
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
		 * Handles one webhook body. Returns [HTTP status, message].
		 *
		 * @param string $raw_body  Raw body.
		 * @param string $signature X-Payvify-Signature header.
		 * @param int    $now       Current Unix time.
		 * @return array{0:int,1:string}
		 */
		public static function process_webhook( $raw_body, $signature, $now ) {
			if ( strlen( (string) $raw_body ) > Payvify_EDD_Rules::MAX_WEBHOOK_BYTES ) {
				return array( 413, 'Payload too large' );
			}
			// Nothing is read or looked up before the signature is checked.
			if ( ! Payvify_EDD_Rules::signature_matches( (string) $raw_body, (string) $signature, self::webhook_secret() ) ) {
				self::log( 'Webhook refused: missing or invalid signature. If real Payvify deliveries fail with 401, paste the webhook secret again.' );
				return array( 401, 'Invalid or missing signature' );
			}
			$data = json_decode( (string) $raw_body, true );
			if ( ! is_array( $data ) ) {
				return array( 400, 'Malformed JSON' );
			}
			if ( ! Payvify_EDD_Rules::timestamp_is_fresh( isset( $data['timestamp'] ) ? $data['timestamp'] : null, $now ) ) {
				self::log( 'Webhook refused: timestamp missing or more than 15 minutes from the server clock. Check the server time.', true );
				return array( 400, 'Stale or missing timestamp' );
			}
			$invoice = Payvify_EDD_Rules::normalize_invoice( $data );
			if ( '' === $invoice['invoice_id'] ) {
				return array( 400, 'Missing invoice_id' );
			}
			$order_id = ctype_digit( $invoice['order_id'] ) ? (int) $invoice['order_id'] : 0;
			$order    = self::get_order( $order_id );
			if ( ! $order ) {
				return array( 404, 'Order not found' );
			}
			if ( '' === self::invoice_currency_for( $order_id, $invoice['invoice_id'] ) ) {
				self::log( 'Webhook refused for order ' . $order_id . ': invoice ' . $invoice['invoice_id'] . ' does not belong to it.', true, $order_id );
				return array( 400, 'Invoice does not belong to this order' );
			}
			return self::apply_invoice_state( $order_id, $invoice, 'webhook' );
		}

		/**
		 * Applies an invoice status to its order (webhook, return check, cron,
		 * checkout). Returns [HTTP status, message].
		 *
		 * @param int    $order_id Order id.
		 * @param array  $invoice  Normalised invoice.
		 * @param string $source   Where the status came from.
		 * @return array{0:int,1:string}
		 */
		public static function apply_invoice_state( $order_id, array $invoice, $source ) {
			$order = self::get_order( $order_id );
			if ( ! $order ) {
				return array( 404, 'Order not found' );
			}
			$is_current = (string) self::meta( $order_id, '_payvify_invoice_id' ) === $invoice['invoice_id'];

			switch ( $invoice['status'] ) {
				case 'paid':
					return self::apply_paid( $order_id, $invoice, $source );

				case 'expired':
					if ( $is_current && self::is_awaiting( $order ) ) {
						self::set_meta( $order_id, '_payvify_invoice_status', 'expired' );
						self::note_once(
							$order_id,
							'expired:' . $invoice['invoice_id'],
							sprintf(
								/* translators: %s: invoice id */
								__( 'Payvify invoice expired without payment (%s). The order is still pending; if the customer pays again, a new invoice is created.', 'payvify-edd' ),
								$invoice['invoice_id']
							)
						);
					}
					return array( 200, 'Expiry recorded' );

				case 'pending':
				case 'confirming':
					if ( $is_current ) {
						self::set_meta( $order_id, '_payvify_invoice_status', $invoice['status'] );
					}
					return array( 200, 'Status acknowledged' );

				default:
					return array( 200, 'Status ignored' );
			}
		}

		/**
		 * @param int    $order_id Order id.
		 * @param array  $invoice  Normalised invoice.
		 * @param string $source   Where the status came from.
		 * @return array{0:int,1:string}
		 */
		private static function apply_paid( $order_id, array $invoice, $source ) {
			$lock    = 'order_' . (int) $order_id;
			$waited  = 0;
			$granted = self::acquire_lock( $lock, 30 );
			while ( ! $granted && $waited < 12 ) {
				usleep( 250000 );
				++$waited;
				$granted = self::acquire_lock( $lock, 30 );
			}
			if ( ! $granted ) {
				return array( 503, 'Order is being updated; retry later' );
			}

			try {
				$order = self::get_order( $order_id );
				if ( ! $order ) {
					return array( 404, 'Order not found' );
				}
				$tx              = $invoice['tx_hash'];
				$applied_tx      = (string) self::meta( $order_id, '_payvify_tx_hash' );
				$applied_invoice = (string) self::meta( $order_id, '_payvify_paid_invoice_id' );
				$order_tx        = method_exists( $order, 'get_transaction_id' ) ? (string) $order->get_transaction_id() : '';
				if ( ( '' !== $tx && ( $applied_tx === $tx || $order_tx === $tx ) )
					|| ( '' === $tx && '' !== $applied_invoice && $applied_invoice === $invoice['invoice_id'] ) ) {
					return array( 200, 'Payment already recorded' );
				}

				$shown_tx = '' !== $tx ? $tx : __( 'not given', 'payvify-edd' );
				$check    = Payvify_EDD_Rules::amount_check( $invoice, (float) $order->total, (string) $order->currency, self::invoice_currency_for( $order_id, $invoice['invoice_id'] ) );
				if ( ! $check['ok'] ) {
					self::note_once(
						$order_id,
						'amount:' . $invoice['invoice_id'] . ':' . $tx,
						sprintf(
							/* translators: 1: invoice id, 2: invoice amount, 3: order amount, 4: transaction */
							__( 'Payvify payment needs manual review: invoice %1$s was for %2$s but the order total is %3$s. The order was not changed. Transaction: %4$s', 'payvify-edd' ),
							$invoice['invoice_id'],
							$check['invoice'],
							$check['order'],
							$shown_tx
						)
					);
					self::log( 'Order ' . $order_id . ': paid invoice ' . $invoice['invoice_id'] . ' does not match the order total (' . $check['invoice'] . ' vs ' . $check['order'] . ').', true, $order_id );
					return array( 200, 'Amount mismatch recorded for manual review' );
				}

				if ( self::is_paid( $order ) ) {
					self::note_once(
						$order_id,
						'paid-twice:' . $invoice['invoice_id'] . ':' . $tx,
						sprintf(
							/* translators: 1: invoice id, 2: transaction */
							__( 'Payvify payment received for invoice %1$s, but this order was already complete. Check whether the customer paid twice; refunds are sent from your own wallet. Transaction: %2$s', 'payvify-edd' ),
							$invoice['invoice_id'],
							$shown_tx
						)
					);
					return array( 200, 'Order already paid' );
				}

				if ( ! self::is_awaiting( $order ) ) {
					self::note_once(
						$order_id,
						'state:' . $invoice['invoice_id'] . ':' . $tx,
						sprintf(
							/* translators: 1: order status, 2: transaction */
							__( 'Payvify payment received while the order status was "%1$s". The order was not changed; review it manually. Transaction: %2$s', 'payvify-edd' ),
							(string) $order->status,
							$shown_tx
						)
					);
					return array( 200, 'Order is not awaiting payment; recorded for manual review' );
				}

				self::set_meta( $order_id, '_payvify_tx_hash', $tx );
				self::set_meta( $order_id, '_payvify_paid_invoice_id', $invoice['invoice_id'] );
				self::set_meta( $order_id, '_payvify_network', $invoice['network'] );
				self::set_meta( $order_id, '_payvify_currency', $invoice['currency'] );
				self::set_meta( $order_id, '_payvify_pay_amount', $invoice['pay_amount'] );
				self::set_meta( $order_id, '_payvify_invoice_status', 'paid' );
				if ( '' !== $tx && function_exists( 'edd_set_payment_transaction_id' ) ) {
					edd_set_payment_transaction_id( $order_id, $tx, (float) $order->total );
				}
				self::note(
					$order_id,
					sprintf(
						/* translators: 1: coin amount, 2: coin, 3: network, 4: transaction */
						__( 'Payvify payment confirmed: %1$s %2$s on %3$s. Transaction: %4$s', 'payvify-edd' ),
						'' !== $invoice['pay_amount'] ? $invoice['pay_amount'] : '?',
						'' !== $invoice['currency'] ? $invoice['currency'] : '?',
						Payvify_EDD_Rules::network_name( $invoice['network'] ),
						$shown_tx
					)
				);
				if ( function_exists( 'edd_update_order_status' ) ) {
					edd_update_order_status( $order_id, 'complete' );
				} else {
					edd_update_payment_status( $order_id, 'complete' );
				}
				self::log( 'Order ' . $order_id . ': completed from ' . $source . ' (invoice ' . $invoice['invoice_id'] . ').' );
				return array( 200, 'Order marked paid' );
			} finally {
				self::release_lock( $lock );
			}
		}

		/* ----------------------------------------------------------------- */
		/* Return page and polling                                            */
		/* ----------------------------------------------------------------- */

		/**
		 * The order on a Payvify confirmation URL, when the visitor may see it
		 * (purchase session or a valid receipt hash).
		 *
		 * @return object|null
		 */
		public static function confirmation_order() {
			// phpcs:disable WordPress.Security.NonceVerification.Recommended -- the session or the signed receipt hash is the credential.
			if ( ! isset( $_GET['payment-confirmation'] ) || Payvify_EDD_Rules::GATEWAY_ID !== sanitize_key( wp_unslash( $_GET['payment-confirmation'] ) ) ) {
				return null;
			}
			$order_id = isset( $_GET['payment-id'] ) ? absint( $_GET['payment-id'] ) : 0;
			$hash     = isset( $_GET['order'] ) ? sanitize_text_field( wp_unslash( $_GET['order'] ) ) : '';
			// phpcs:enable WordPress.Security.NonceVerification.Recommended
			$order = self::get_order( $order_id );
			if ( ! $order || Payvify_EDD_Rules::GATEWAY_ID !== (string) $order->gateway ) {
				return null;
			}
			$session = function_exists( 'edd_get_purchase_session' ) ? edd_get_purchase_session() : array();
			$allowed = is_array( $session ) && ! empty( $session['purchase_key'] ) && hash_equals( (string) $order->payment_key, (string) $session['purchase_key'] );
			if ( ! $allowed && '' !== $hash && method_exists( $order, 'is_receipt_hash_valid' ) ) {
				$allowed = $order->is_receipt_hash_valid( $hash );
				if ( $allowed && function_exists( 'edd_set_purchase_session' ) ) {
					edd_set_purchase_session( array( 'purchase_key' => $order->payment_key ) );
				}
			}
			return $allowed ? $order : null;
		}

		/**
		 * template_redirect: ask Payvify for the status when the customer returns
		 * (at most once every 15 seconds per order).
		 */
		public static function check_on_return() {
			$order = self::confirmation_order();
			if ( ! $order || ! self::is_awaiting( $order ) || '' === (string) self::meta( $order->id, '_payvify_invoice_id' ) ) {
				return;
			}
			$throttle = 'payvify_edd_checked_' . (int) $order->id;
			if ( get_transient( $throttle ) ) {
				return;
			}
			set_transient( $throttle, 1, 15 );
			self::check_order( (int) $order->id, 'return', 8 );
		}

		/**
		 * Confirmation page text while the payment is not confirmed yet.
		 *
		 * @param string $content Page content.
		 * @return string
		 */
		public static function confirmation_content( $content ) {
			$order = self::confirmation_order();
			if ( ! $order ) {
				return $content;
			}
			if ( function_exists( 'edd_empty_cart' ) ) {
				edd_empty_cart();
			}
			if ( ! self::is_awaiting( $order ) ) {
				return $content;
			}
			$url     = (string) self::meta( $order->id, '_payvify_payment_url' );
			$status  = (string) self::meta( $order->id, '_payvify_invoice_status' );
			$expires = strtotime( (string) self::meta( $order->id, '_payvify_expires_at' ) );
			$open    = Payvify_EDD_Rules::is_open_invoice( '' !== $status ? $status : 'pending', false === $expires ? null : $expires, self::now(), 0 );
			$html    = '<div class="edd-alert edd-alert-info payvify-payment-pending" role="status"><p>';
			$html   .= esc_html__( 'We have not received confirmation of your crypto payment yet. If you have paid, it is usually confirmed within a few minutes; this page checks again every 20 seconds.', 'payvify-edd' );
			$html   .= '</p>';
			if ( $open && '' !== $url ) {
				$html .= '<p><a href="' . esc_url( $url ) . '">' . esc_html__( 'Return to the payment page', 'payvify-edd' ) . '</a></p>';
			}
			$html .= '</div><script>setTimeout( function () { window.location.reload(); }, 20000 );</script>';
			return $html;
		}

		/**
		 * Asks Payvify for the invoice of an order and applies the answer.
		 *
		 * @param int    $order_id Order id.
		 * @param string $source   "return" or "poll".
		 * @param int    $timeout  Seconds.
		 */
		public static function check_order( $order_id, $source, $timeout = 8 ) {
			$id = (string) self::meta( $order_id, '_payvify_invoice_id' );
			if ( '' === $id || ! Payvify_EDD_Rules::is_trusted_api_base( self::api_base() ) ) {
				return;
			}
			$result = self::api()->get_invoice( $id, $timeout );
			if ( ! $result['ok'] ) {
				self::log( 'Order ' . $order_id . ': status check for ' . $id . ' failed (HTTP ' . $result['status'] . ( '' !== $result['error'] ? ' - ' . $result['error'] : '' ) . ').', 404 === $result['status'], $order_id );
				return;
			}
			$invoice = Payvify_EDD_Rules::normalize_invoice( $result['body'] );
			if ( $invoice['invoice_id'] !== $id || ( '' !== $invoice['order_id'] && $invoice['order_id'] !== (string) (int) $order_id ) ) {
				self::log( 'Order ' . $order_id . ': status check answered for another invoice or order; ignored.', true, $order_id );
				return;
			}
			$outcome = self::apply_invoice_state( $order_id, $invoice, $source );
			self::log( 'Order ' . $order_id . ': ' . $source . ' check of ' . $id . ' is ' . $invoice['status'] . ': ' . $outcome[1] );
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
		 * Schedules the status check if it is missing (self-heal).
		 */
		public static function ensure_cron() {
			if ( function_exists( 'wp_next_scheduled' ) && ! wp_next_scheduled( self::CRON_HOOK ) ) {
				wp_schedule_event( time() + 120, self::CRON_INTERVAL, self::CRON_HOOK );
			}
		}

		public static function activate() {
			self::ensure_cron();
		}

		/**
		 * Settings and order data are kept.
		 */
		public static function deactivate() {
			if ( function_exists( 'wp_clear_scheduled_hook' ) ) {
				wp_clear_scheduled_hook( self::CRON_HOOK );
			}
		}

		/**
		 * Cron job: up to 20 pending Payvify orders from the last 48 hours, least
		 * recently checked first.
		 */
		public static function run_poll() {
			if ( ! function_exists( 'edd_get_orders' ) || ! Payvify_EDD_Rules::is_trusted_api_base( self::api_base() ) ) {
				return;
			}
			if ( get_transient( 'payvify_edd_poll_running' ) ) {
				return;
			}
			set_transient( 'payvify_edd_poll_running', 1, 120 );
			$started = microtime( true );
			try {
				$orders = edd_get_orders(
					array(
						'gateway'            => Payvify_EDD_Rules::GATEWAY_ID,
						'type'               => 'sale',
						'status__in'         => Payvify_EDD_Rules::AWAITING_STATUSES,
						'date_created_query' => array(
							'after'     => gmdate( 'Y-m-d H:i:s', time() - self::POLL_WINDOW ),
							'inclusive' => true,
						),
						'number'             => 100,
						'orderby'            => 'date_created',
						'order'              => 'DESC',
					)
				);
				$candidates = array();
				foreach ( (array) $orders as $order ) {
					if ( is_object( $order ) && '' !== (string) self::meta( $order->id, '_payvify_invoice_id' ) ) {
						$candidates[] = array( (int) $order->id, (int) self::meta( $order->id, '_payvify_last_polled_at' ) );
					}
				}
				usort(
					$candidates,
					function ( $a, $b ) {
						return $a[1] <=> $b[1];
					}
				);
				$checked = 0;
				foreach ( array_slice( $candidates, 0, self::POLL_BATCH ) as $candidate ) {
					if ( microtime( true ) - $started > self::POLL_BUDGET ) {
						break;
					}
					self::set_meta( $candidate[0], '_payvify_last_polled_at', time() );
					self::check_order( $candidate[0], 'poll', 8 );
					++$checked;
				}
				self::log( 'Status check run: ' . $checked . ' order(s) checked.' );
			} finally {
				delete_transient( 'payvify_edd_poll_running' );
			}
		}

		/**
		 * Invoice details on the admin order screen.
		 *
		 * @param int $order_id Order id.
		 */
		public static function admin_order_details( $order_id ) {
			$invoice_id = (string) self::meta( $order_id, '_payvify_invoice_id' );
			if ( '' === $invoice_id ) {
				return;
			}
			$status = (string) self::meta( $order_id, '_payvify_invoice_status' );
			$tx     = (string) self::meta( $order_id, '_payvify_tx_hash' );
			$link   = Payvify_EDD_Rules::explorer_tx_url( (string) self::meta( $order_id, '_payvify_network' ), $tx );
			echo '<div class="edd-admin-box-inside payvify-order-details"><p><strong>' . esc_html__( 'Payvify invoice:', 'payvify-edd' ) . '</strong> <code>' . esc_html( $invoice_id ) . '</code>';
			if ( '' !== $status ) {
				echo ' (' . esc_html( $status ) . ')';
			}
			if ( '' !== $tx ) {
				echo '<br><strong>' . esc_html__( 'Transaction:', 'payvify-edd' ) . '</strong> ';
				echo '' !== $link ? '<a href="' . esc_url( $link ) . '" target="_blank" rel="noopener noreferrer">' . esc_html( $tx ) . '</a>' : '<code>' . esc_html( $tx ) . '</code>';
			}
			echo '</p></div>';
		}
	}
}

// Registered when the file loads: activation runs before plugins_loaded boots the gateway.
add_filter( 'cron_schedules', array( 'Payvify_EDD_Gateway', 'cron_schedules' ) ); // phpcs:ignore WordPress.WP.CronInterval.CronSchedulesInterval -- 10 minutes is intended.
add_action( 'plugins_loaded', 'payvify_edd_boot', 20 );

/**
 * Boots the gateway once Easy Digital Downloads 3 is loaded.
 */
function payvify_edd_boot() {
	if ( ! function_exists( 'edd_get_order' ) ) {
		add_action( 'admin_notices', 'payvify_edd_notice_missing' );
		return;
	}
	Payvify_EDD_Gateway::boot();
}

/**
 * Shown when Easy Digital Downloads 3 is not active.
 */
function payvify_edd_notice_missing() {
	if ( current_user_can( 'activate_plugins' ) ) {
		echo '<div class="notice notice-error"><p>' . esc_html__( 'Payvify for Easy Digital Downloads needs Easy Digital Downloads 3.0 or later. Install or update Easy Digital Downloads, then open Downloads > Settings > Payments > Payvify.', 'payvify-edd' ) . '</p></div>';
	}
}

register_activation_hook( __FILE__, array( 'Payvify_EDD_Gateway', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'Payvify_EDD_Gateway', 'deactivate' ) );
