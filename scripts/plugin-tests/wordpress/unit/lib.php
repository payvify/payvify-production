<?php
/**
 * Minimal WordPress stand-ins and a tiny test runner for the Payvify WordPress
 * plugins. Plain PHP: no WordPress, no Composer. Loaded by wc-unit.php and
 * edd-unit.php, which run in Docker (php:8.3-cli and php:7.4-cli).
 */

error_reporting( E_ALL );
ini_set( 'display_errors', '1' );
set_error_handler(
	function ( $severity, $message, $file, $line ) {
		throw new ErrorException( $message, 0, $severity, $file, $line );
	}
);

define( 'ABSPATH', __DIR__ . '/' );
define( 'MINUTE_IN_SECONDS', 60 );
define( 'HOUR_IN_SECONDS', 3600 );
define( 'DAY_IN_SECONDS', 86400 );

/* ------------------------------------------------------------------------- */
/* Test runner                                                                */
/* ------------------------------------------------------------------------- */

$GLOBALS['pv_tests']  = array();
$GLOBALS['pv_failed'] = 0;
$GLOBALS['pv_passed'] = 0;

function pv_test( $name, $fn ) {
	$GLOBALS['pv_tests'][] = array( $name, $fn );
}

class PV_Assert_Failed extends Exception {}

function pv_assert( $cond, $message ) {
	if ( ! $cond ) {
		throw new PV_Assert_Failed( $message );
	}
}

function pv_same( $expected, $actual, $message ) {
	if ( $expected !== $actual ) {
		throw new PV_Assert_Failed( $message . "\n      expected: " . var_export( $expected, true ) . "\n      actual:   " . var_export( $actual, true ) );
	}
}

function pv_contains( $needle, $haystack, $message ) {
	if ( false === strpos( (string) $haystack, (string) $needle ) ) {
		throw new PV_Assert_Failed( $message . "\n      missing: " . $needle . "\n      in:      " . $haystack );
	}
}

function pv_run( $title ) {
	echo $title . ' (PHP ' . PHP_VERSION . ")\n";
	foreach ( $GLOBALS['pv_tests'] as $test ) {
		list( $name, $fn ) = $test;
		pv_reset_world();
		try {
			$fn();
			++$GLOBALS['pv_passed'];
			echo '  ok   ' . $name . "\n";
		} catch ( Throwable $e ) {
			++$GLOBALS['pv_failed'];
			echo '  FAIL ' . $name . "\n      " . get_class( $e ) . ': ' . $e->getMessage() . "\n";
			if ( ! $e instanceof PV_Assert_Failed ) {
				echo '      at ' . $e->getFile() . ':' . $e->getLine() . "\n";
			}
		}
	}
	echo sprintf( "%d passed, %d failed\n", $GLOBALS['pv_passed'], $GLOBALS['pv_failed'] );
	exit( $GLOBALS['pv_failed'] > 0 ? 1 : 0 );
}

/* ------------------------------------------------------------------------- */
/* World state (reset before every test, hooks kept)                           */
/* ------------------------------------------------------------------------- */

$GLOBALS['pv_hooks']       = array();
$GLOBALS['pv_options']     = array();
$GLOBALS['pv_transients']  = array();
$GLOBALS['pv_http_queue']  = array();
$GLOBALS['pv_http_log']    = array();
$GLOBALS['pv_cron']        = array();
$GLOBALS['pv_caps']        = true;
$GLOBALS['pv_query_vars']  = array();
$GLOBALS['pv_settings_errors'] = array();
$GLOBALS['pv_world_resetters'] = array();

function pv_reset_world() {
	$GLOBALS['pv_options']         = array();
	$GLOBALS['pv_transients']      = array();
	$GLOBALS['pv_http_queue']      = array();
	$GLOBALS['pv_http_log']        = array();
	$GLOBALS['pv_cron']            = array();
	$GLOBALS['pv_caps']            = true;
	$GLOBALS['pv_query_vars']      = array();
	$GLOBALS['pv_settings_errors'] = array();
	$GLOBALS['wpdb']               = new PV_Fake_WPDB();
	$_GET                          = array();
	$_POST                         = array();
	foreach ( $GLOBALS['pv_world_resetters'] as $fn ) {
		$fn();
	}
}

/* ------------------------------------------------------------------------- */
/* Hooks                                                                      */
/* ------------------------------------------------------------------------- */

function add_filter( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
	$GLOBALS['pv_hooks'][ $hook ][ $priority ][] = array( $callback, $accepted_args );
	return true;
}

function add_action( $hook, $callback, $priority = 10, $accepted_args = 1 ) {
	return add_filter( $hook, $callback, $priority, $accepted_args );
}

function has_action( $hook ) {
	return ! empty( $GLOBALS['pv_hooks'][ $hook ] );
}

function apply_filters( $hook, $value, ...$args ) {
	if ( empty( $GLOBALS['pv_hooks'][ $hook ] ) ) {
		return $value;
	}
	$callbacks = $GLOBALS['pv_hooks'][ $hook ];
	ksort( $callbacks );
	foreach ( $callbacks as $list ) {
		foreach ( $list as $entry ) {
			$params = array_slice( array_merge( array( $value ), $args ), 0, max( 1, (int) $entry[1] ) );
			$value  = call_user_func_array( $entry[0], $params );
		}
	}
	return $value;
}

function do_action( $hook, ...$args ) {
	if ( empty( $GLOBALS['pv_hooks'][ $hook ] ) ) {
		return;
	}
	$callbacks = $GLOBALS['pv_hooks'][ $hook ];
	ksort( $callbacks );
	foreach ( $callbacks as $list ) {
		foreach ( $list as $entry ) {
			call_user_func_array( $entry[0], array_slice( $args, 0, max( 0, (int) $entry[1] ) ) );
		}
	}
}

$GLOBALS['pv_activation'] = array();
function register_activation_hook( $file, $callback ) {
	$GLOBALS['pv_activation'][] = $callback;
}
$GLOBALS['pv_deactivation'] = array();
function register_deactivation_hook( $file, $callback ) {
	$GLOBALS['pv_deactivation'][] = $callback;
}
function plugin_basename( $file ) {
	return basename( dirname( $file ) ) . '/' . basename( $file );
}

/* ------------------------------------------------------------------------- */
/* Options, transients, cron                                                   */
/* ------------------------------------------------------------------------- */

function get_option( $name, $default = false ) {
	return array_key_exists( $name, $GLOBALS['pv_options'] ) ? $GLOBALS['pv_options'][ $name ] : $default;
}
function update_option( $name, $value, $autoload = null ) {
	$GLOBALS['pv_options'][ $name ] = $value;
	return true;
}
function delete_option( $name ) {
	unset( $GLOBALS['pv_options'][ $name ] );
	return true;
}
function get_transient( $name ) {
	return isset( $GLOBALS['pv_transients'][ $name ] ) ? $GLOBALS['pv_transients'][ $name ] : false;
}
function set_transient( $name, $value, $ttl = 0 ) {
	$GLOBALS['pv_transients'][ $name ] = $value;
	return true;
}
function delete_transient( $name ) {
	unset( $GLOBALS['pv_transients'][ $name ] );
	return true;
}
function wp_next_scheduled( $hook ) {
	return isset( $GLOBALS['pv_cron'][ $hook ] ) ? $GLOBALS['pv_cron'][ $hook ]['time'] : false;
}
function wp_get_schedules() {
	return apply_filters( 'cron_schedules', array() );
}
function wp_schedule_event( $time, $recurrence, $hook ) {
	$schedules = wp_get_schedules();
	if ( ! isset( $schedules[ $recurrence ] ) ) {
		return false;
	}
	$GLOBALS['pv_cron'][ $hook ] = array(
		'time'       => $time,
		'recurrence' => $recurrence,
	);
	return true;
}
function wp_clear_scheduled_hook( $hook ) {
	unset( $GLOBALS['pv_cron'][ $hook ] );
	return 1;
}

/* ------------------------------------------------------------------------- */
/* Formatting and escaping                                                     */
/* ------------------------------------------------------------------------- */

function __( $text, $domain = '' ) {
	return $text;
}
function esc_html__( $text, $domain = '' ) {
	return esc_html( $text );
}
function esc_html_e( $text, $domain = '' ) {
	echo esc_html( $text );
}
function esc_html( $text ) {
	return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' );
}
function esc_attr( $text ) {
	return htmlspecialchars( (string) $text, ENT_QUOTES, 'UTF-8' );
}
function esc_url( $url ) {
	return htmlspecialchars( (string) $url, ENT_QUOTES, 'UTF-8' );
}
function esc_url_raw( $url ) {
	return (string) $url;
}
function wp_kses_post( $text ) {
	return (string) $text;
}
function wpautop( $text ) {
	return '<p>' . $text . '</p>';
}
function wptexturize( $text ) {
	return $text;
}
function sanitize_text_field( $text ) {
	return trim( strip_tags( (string) $text ) );
}
function sanitize_key( $key ) {
	return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $key ) );
}
function wp_unslash( $value ) {
	return is_string( $value ) ? stripslashes( $value ) : $value;
}
function absint( $value ) {
	return abs( (int) $value );
}
function wp_json_encode( $data ) {
	return json_encode( $data );
}
function wp_specialchars_decode( $text, $quote = ENT_NOQUOTES ) {
	return htmlspecialchars_decode( (string) $text, $quote );
}
function wp_parse_url( $url, $component = -1 ) {
	return parse_url( (string) $url, $component );
}
function home_url( $path = '' ) {
	return 'http://shop.test/' . ltrim( (string) $path, '/' );
}
function admin_url( $path = '' ) {
	return 'http://shop.test/wp-admin/' . ltrim( (string) $path, '/' );
}
function add_query_arg( $args, $url ) {
	$sep = false === strpos( $url, '?' ) ? '?' : '&';
	if ( is_string( $args ) ) {
		$args = array( $args => func_get_arg( 1 ) );
		$url  = func_get_arg( 2 );
		$sep  = false === strpos( $url, '?' ) ? '?' : '&';
	}
	return $url . $sep . http_build_query( $args );
}
function get_bloginfo( $what = '' ) {
	return 'Test Shop &amp; Co';
}
function get_query_var( $name ) {
	return isset( $GLOBALS['pv_query_vars'][ $name ] ) ? $GLOBALS['pv_query_vars'][ $name ] : '';
}

/* ------------------------------------------------------------------------- */
/* Users, nonces, AJAX                                                         */
/* ------------------------------------------------------------------------- */

function current_user_can( $cap ) {
	return (bool) $GLOBALS['pv_caps'];
}
function get_current_user_id() {
	return 1;
}
function wp_create_nonce( $action ) {
	return 'nonce-' . $action;
}
function wp_verify_nonce( $nonce, $action ) {
	return $nonce === 'nonce-' . $action ? 1 : false;
}
function check_ajax_referer( $action, $field, $die = true ) {
	return isset( $_POST[ $field ] ) && $_POST[ $field ] === 'nonce-' . $action ? 1 : false;
}

class PV_Json_Response extends Exception {
	public $success;
	public $data;
	public $status;
	public function __construct( $success, $data, $status ) {
		parent::__construct( 'json response' );
		$this->success = $success;
		$this->data    = $data;
		$this->status  = $status;
	}
}
function wp_send_json_success( $data = null, $status = null ) {
	throw new PV_Json_Response( true, $data, $status );
}
function wp_send_json_error( $data = null, $status = null ) {
	throw new PV_Json_Response( false, $data, $status );
}
function wp_doing_ajax() {
	return false;
}
function is_admin() {
	return false;
}
function add_settings_error( $setting, $code, $message, $type = 'error' ) {
	$GLOBALS['pv_settings_errors'][] = array( $setting, $code, $message, $type );
}
function status_header( $code ) {}
function nocache_headers() {}

/* ------------------------------------------------------------------------- */
/* HTTP                                                                       */
/* ------------------------------------------------------------------------- */

class WP_Error {
	private $message;
	public function __construct( $code = '', $message = '' ) {
		$this->message = $message;
	}
	public function get_error_message() {
		return $this->message;
	}
}
function is_wp_error( $thing ) {
	return $thing instanceof WP_Error;
}

/**
 * Queues a fake answer. $match is "METHOD path-substring".
 */
function pv_http_respond( $match, $status, $body ) {
	$GLOBALS['pv_http_queue'][] = array( $match, $status, $body );
}

function wp_remote_request( $url, $args ) {
	$GLOBALS['pv_http_log'][] = array(
		'url'  => $url,
		'args' => $args,
	);
	foreach ( $GLOBALS['pv_http_queue'] as $i => $entry ) {
		list( $method, $needle ) = explode( ' ', $entry[0], 2 );
		if ( $method === $args['method'] && false !== strpos( $url, $needle ) ) {
			unset( $GLOBALS['pv_http_queue'][ $i ] );
			if ( $entry[1] instanceof WP_Error ) {
				return $entry[1];
			}
			return array(
				'response' => array( 'code' => $entry[1] ),
				'body'     => is_string( $entry[2] ) ? $entry[2] : json_encode( $entry[2] ),
			);
		}
	}
	return new WP_Error( 'http_request_failed', 'cURL error 7: no fake response for ' . $args['method'] . ' ' . $url );
}
function wp_remote_retrieve_response_code( $response ) {
	return isset( $response['response']['code'] ) ? $response['response']['code'] : 0;
}
function wp_remote_retrieve_body( $response ) {
	return isset( $response['body'] ) ? $response['body'] : '';
}

function pv_requests( $method, $needle = '' ) {
	return array_values(
		array_filter(
			$GLOBALS['pv_http_log'],
			function ( $r ) use ( $method, $needle ) {
				return $r['args']['method'] === $method && ( '' === $needle || false !== strpos( $r['url'], $needle ) );
			}
		)
	);
}

/* ------------------------------------------------------------------------- */
/* $wpdb (only what the order lock uses)                                       */
/* ------------------------------------------------------------------------- */

class PV_Fake_WPDB {
	public $options = 'wp_options';
	public $rows    = array();
	public function prepare( $query, ...$args ) {
		return array(
			'q' => $query,
			'a' => $args,
		);
	}
	public function query( $prepared ) {
		$q = $prepared['q'];
		$a = $prepared['a'];
		if ( 0 === strpos( $q, 'INSERT IGNORE' ) ) {
			if ( array_key_exists( $a[0], $this->rows ) ) {
				return 0;
			}
			$this->rows[ $a[0] ] = $a[1];
			return 1;
		}
		if ( 0 === strpos( $q, 'UPDATE' ) ) {
			if ( isset( $this->rows[ $a[1] ] ) && $this->rows[ $a[1] ] === $a[2] ) {
				$this->rows[ $a[1] ] = $a[0];
				return 1;
			}
			return 0;
		}
		if ( 0 === strpos( $q, 'DELETE' ) ) {
			$had = array_key_exists( $a[0], $this->rows );
			unset( $this->rows[ $a[0] ] );
			return $had ? 1 : 0;
		}
		return false;
	}
	public function get_var( $prepared ) {
		$a = $prepared['a'];
		return array_key_exists( $a[0], $this->rows ) ? $this->rows[ $a[0] ] : null;
	}
}
$GLOBALS['wpdb'] = new PV_Fake_WPDB();

/* ------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* ------------------------------------------------------------------------- */

function pv_key() {
	return 'pvf_live_' . str_repeat( 'a1', 24 );
}
function pv_secret() {
	return 'whsec_' . str_repeat( 'b2', 24 );
}
function pv_sign( $raw, $secret = null ) {
	return 'sha256=' . hash_hmac( 'sha256', $raw, null === $secret ? pv_secret() : $secret );
}
function pv_iso( $time ) {
	return gmdate( 'Y-m-d\TH:i:s.000\Z', $time );
}
function pv_webhook_body( array $overrides = array() ) {
	return json_encode(
		array_merge(
			array(
				'event'            => 'invoice.paid',
				'invoice_id'       => 'inv_00000000000000000001',
				'order_id'         => '101',
				'merchant_id'      => 'mrc_test',
				'status'           => 'paid',
				'base_amount'      => 25.0,
				'amount_currency'  => 'USD',
				'requested_amount' => 25.0,
				'pay_amount'       => '25.00',
				'merchant_amount'  => '24.88',
				'fee_amount'       => '0.12',
				'fee_percent'      => 0.5,
				'currency'         => 'USDC',
				'network'          => 'base',
				'settlement_mode'  => 'router_split',
				'tx_hash'          => '0x' . str_repeat( 'c3', 32 ),
				'confirmations'    => 3,
				'metadata'         => array( 'platform' => 'test' ),
				'paid_at'          => pv_iso( time() ),
				'timestamp'        => pv_iso( time() ),
			),
			$overrides
		)
	);
}
