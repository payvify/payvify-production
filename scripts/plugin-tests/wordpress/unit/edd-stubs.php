<?php
/**
 * Easy Digital Downloads 3 stand-ins: options, orders, order meta, notes,
 * transactions, statuses, sessions and the checkout helpers the gateway uses.
 */

define( 'EDD_VERSION', '3.7.3' );

$GLOBALS['edd_options']       = array();
$GLOBALS['pv_edd_currency']   = 'USD';
$GLOBALS['pv_edd_orders']     = array();
$GLOBALS['pv_edd_meta']       = array();
$GLOBALS['pv_edd_notes']      = array();
$GLOBALS['pv_edd_tx']         = array();
$GLOBALS['pv_edd_completions'] = array();
$GLOBALS['pv_edd_logs']       = array();
$GLOBALS['pv_edd_errors']     = array();
$GLOBALS['pv_edd_session']    = array();
$GLOBALS['pv_edd_purchase']   = array();
$GLOBALS['pv_edd_next_id']    = 500;

$GLOBALS['pv_world_resetters'][] = function () {
	$GLOBALS['edd_options']        = array();
	$GLOBALS['pv_edd_currency']    = 'USD';
	$GLOBALS['pv_edd_orders']      = array();
	$GLOBALS['pv_edd_meta']        = array();
	$GLOBALS['pv_edd_notes']       = array();
	$GLOBALS['pv_edd_tx']          = array();
	$GLOBALS['pv_edd_completions'] = array();
	$GLOBALS['pv_edd_logs']        = array();
	$GLOBALS['pv_edd_errors']      = array();
	$GLOBALS['pv_edd_session']     = array();
	$GLOBALS['pv_edd_purchase']    = array();
	$GLOBALS['pv_edd_next_id']     = 500;
	Payvify_EDD_Gateway::$api_client = null;
	Payvify_EDD_Gateway::$now        = null;
};

function edd_get_option( $key, $default = false ) {
	return ! empty( $GLOBALS['edd_options'][ $key ] ) ? $GLOBALS['edd_options'][ $key ] : $default;
}
function edd_get_currency() {
	return $GLOBALS['pv_edd_currency'];
}

class PV_EDD_Order {
	public $id;
	public $status       = 'pending';
	public $total        = '15.00';
	public $currency     = 'USD';
	public $gateway      = 'payvify';
	public $payment_key  = 'key_abc';
	public $email        = 'buyer@example.com';
	public $type         = 'sale';
	public $order_number = '';
	public $date_created;
	public function __construct( $id ) {
		$this->id           = (int) $id;
		$this->date_created = gmdate( 'Y-m-d H:i:s' );
	}
	public function get_number() {
		return '' !== $this->order_number ? $this->order_number : (string) $this->id;
	}
	public function get_transaction_id() {
		return isset( $GLOBALS['pv_edd_tx'][ $this->id ] ) ? $GLOBALS['pv_edd_tx'][ $this->id ] : '';
	}
	public function get_receipt_hash() {
		return hash_hmac( 'sha256', $this->id . $this->payment_key . $this->email, 'store-key' );
	}
	public function is_receipt_hash_valid( $hash ) {
		return hash_equals( $this->get_receipt_hash(), (string) $hash );
	}
}

function pv_edd_order( $id, array $props = array(), array $meta = array() ) {
	$order = new PV_EDD_Order( $id );
	foreach ( $props as $k => $v ) {
		$order->$k = $v;
	}
	$GLOBALS['pv_edd_orders'][ $id ] = $order;
	$GLOBALS['pv_edd_meta'][ $id ]   = $meta;
	return $order;
}

function edd_get_order( $id ) {
	return isset( $GLOBALS['pv_edd_orders'][ (int) $id ] ) ? $GLOBALS['pv_edd_orders'][ (int) $id ] : false;
}
function edd_get_order_meta( $id, $key = '', $single = false ) {
	return isset( $GLOBALS['pv_edd_meta'][ (int) $id ][ $key ] ) ? $GLOBALS['pv_edd_meta'][ (int) $id ][ $key ] : '';
}
function edd_update_order_meta( $id, $key, $value, $prev = '' ) {
	$GLOBALS['pv_edd_meta'][ (int) $id ][ $key ] = $value;
	return true;
}
function edd_insert_payment_note( $id, $note ) {
	$GLOBALS['pv_edd_notes'][ (int) $id ][] = $note;
	return true;
}
function edd_set_payment_transaction_id( $id, $tx, $amount = false ) {
	$GLOBALS['pv_edd_tx'][ (int) $id ] = $tx;
	return true;
}
function edd_update_order_status( $id, $status ) {
	$order = edd_get_order( $id );
	if ( ! $order || $order->status === $status ) {
		return false;
	}
	$order->status = $status;
	if ( 'complete' === $status ) {
		$GLOBALS['pv_edd_completions'][ (int) $id ] = ( isset( $GLOBALS['pv_edd_completions'][ (int) $id ] ) ? $GLOBALS['pv_edd_completions'][ (int) $id ] : 0 ) + 1;
	}
	return true;
}
function edd_build_order( $data ) {
	$id                = ++$GLOBALS['pv_edd_next_id'];
	$order             = pv_edd_order( $id );
	$order->total      = number_format( (float) $data['price'], 2, '.', '' );
	$order->currency   = $data['currency'];
	$order->gateway    = $data['gateway'];
	$order->payment_key = $data['purchase_key'];
	$order->email      = $data['user_email'];
	$GLOBALS['pv_edd_last_build'] = $data;
	return $id;
}
function edd_get_orders( $args ) {
	$after = isset( $args['date_created_query']['after'] ) ? strtotime( $args['date_created_query']['after'] . ' UTC' ) : 0;
	$out   = array();
	foreach ( $GLOBALS['pv_edd_orders'] as $order ) {
		if ( isset( $args['gateway'] ) && $order->gateway !== $args['gateway'] ) {
			continue;
		}
		if ( isset( $args['status__in'] ) && ! in_array( $order->status, $args['status__in'], true ) ) {
			continue;
		}
		if ( strtotime( $order->date_created . ' UTC' ) < $after ) {
			continue;
		}
		$out[] = $order;
	}
	return array_slice( $out, 0, isset( $args['number'] ) ? (int) $args['number'] : 30 );
}
function edd_record_gateway_error( $title, $message, $parent = 0 ) {
	$GLOBALS['pv_edd_logs'][] = array( 'gateway_error', $message, $parent );
}
function edd_debug_log( $message, $force = false ) {
	$GLOBALS['pv_edd_logs'][] = array( 'debug', $message, 0 );
}
function edd_set_error( $id, $message ) {
	$GLOBALS['pv_edd_errors'][ $id ] = $message;
}
class PV_Redirect extends Exception {
	public $url;
	public function __construct( $url ) {
		parent::__construct( 'redirect ' . $url );
		$this->url = $url;
	}
}
function edd_send_back_to_checkout( $args = array() ) {
	throw new PV_Redirect( 'http://shop.test/checkout/' . ( is_string( $args ) ? $args : '' ) );
}
function wp_die( $message = '', $title = '', $args = array() ) {
	throw new PV_Redirect( 'die:' . $message );
}
function edd_get_confirmation_page_uri() {
	return 'http://shop.test/confirmation/';
}
function edd_get_success_page_uri( $query = null ) {
	return 'http://shop.test/receipt/' . ( $query ? $query : '' );
}
function edd_get_purchase_session() {
	return $GLOBALS['pv_edd_purchase'];
}
function edd_set_purchase_session( $data ) {
	$GLOBALS['pv_edd_purchase'] = $data;
}
function edd_empty_cart() {
	$GLOBALS['pv_edd_cart_emptied'] = true;
}
class PV_EDD_Session {
	public function set( $key, $value ) {
		$GLOBALS['pv_edd_session'][ $key ] = $value;
	}
	public function get( $key ) {
		return isset( $GLOBALS['pv_edd_session'][ $key ] ) ? $GLOBALS['pv_edd_session'][ $key ] : false;
	}
}
class PV_EDD_Main {
	public $session;
	public function __construct() {
		$this->session = new PV_EDD_Session();
	}
}
function EDD() {
	static $edd = null;
	if ( null === $edd ) {
		$edd = new PV_EDD_Main();
	}
	return $edd;
}

function pv_edd_settings( array $overrides = array() ) {
	$GLOBALS['edd_options'] = array_merge(
		array(
			'gateways'               => array( 'payvify' => '1' ),
			'payvify_api_key'        => pv_key(),
			'payvify_webhook_secret' => pv_secret(),
			'payvify_api_base'       => 'https://payvify.io',
			'payvify_coins'          => 'any',
		),
		$overrides
	);
}

function pv_edd_notes( $id, $text ) {
	$notes = isset( $GLOBALS['pv_edd_notes'][ $id ] ) ? $GLOBALS['pv_edd_notes'][ $id ] : array();
	return count(
		array_filter(
			$notes,
			function ( $n ) use ( $text ) {
				return false !== strpos( $n, $text );
			}
		)
	);
}
