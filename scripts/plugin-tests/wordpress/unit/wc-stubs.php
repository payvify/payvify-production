<?php
/**
 * WooCommerce stand-ins: just enough of WC_Settings_API, WC_Payment_Gateway,
 * WC_Order, WC() and the order functions for the Payvify gateway.
 */

require_once __DIR__ . '/wc-namespaced-stubs.php';

define( 'WC_VERSION', '11.3.1' );

$GLOBALS['pv_store_currency'] = 'USD';
$GLOBALS['pv_orders']         = array();
$GLOBALS['pv_order_lookups']  = 0;
$GLOBALS['pv_notices']        = array();
$GLOBALS['pv_logs']           = array();
$GLOBALS['pv_admin_errors']   = array();
$GLOBALS['pv_scripts']        = array();

$GLOBALS['pv_world_resetters'][] = function () {
	$GLOBALS['pv_store_currency'] = 'USD';
	$GLOBALS['pv_orders']         = array();
	$GLOBALS['pv_order_lookups']  = 0;
	$GLOBALS['pv_notices']        = array();
	$GLOBALS['pv_logs']           = array();
	$GLOBALS['pv_admin_errors']   = array();
	$GLOBALS['pv_scripts']        = array();
	PV_WC::$instance              = null;
	\Automattic\WooCommerce\Utilities\FeaturesUtil::$declared = array();
};

function get_woocommerce_currency() {
	return $GLOBALS['pv_store_currency'];
}

$GLOBALS['pv_is_order_received'] = false;
$GLOBALS['pv_world_resetters'][] = function () {
	$GLOBALS['pv_is_order_received'] = false;
	// Each test is a fresh request: the unpaid-order cleanup's check budget starts at zero.
	if ( class_exists( 'Payvify_WC_Plugin' ) ) {
		$counter = new ReflectionProperty( 'Payvify_WC_Plugin', 'cancel_checks' );
		$counter->setAccessible( true );
		$counter->setValue( null, 0 );
	}
};
function is_order_received_page() {
	return (bool) $GLOBALS['pv_is_order_received'];
}

function wc_add_notice( $message, $type = 'success' ) {
	$GLOBALS['pv_notices'][] = array( $type, $message );
}

function wc_clean( $value ) {
	return is_string( $value ) ? sanitize_text_field( $value ) : $value;
}

function wc_get_order_status_name( $status ) {
	return ucfirst( str_replace( '-', ' ', $status ) );
}

class PV_Logger {
	public function log( $level, $message, $context = array() ) {
		$GLOBALS['pv_logs'][] = array( $level, $message, isset( $context['source'] ) ? $context['source'] : '' );
	}
}
function wc_get_logger() {
	return new PV_Logger();
}

class WC_Admin_Settings {
	public static function add_error( $text ) {
		$GLOBALS['pv_admin_errors'][] = $text;
	}
}

function wp_script_is( $handle, $list = 'enqueued' ) {
	return isset( $GLOBALS['pv_scripts'][ $handle ] );
}
function wp_register_script( $handle, $src, $deps = array(), $ver = false, $in_footer = false ) {
	$GLOBALS['pv_scripts'][ $handle ] = array(
		'src'       => $src,
		'deps'      => $deps,
		'ver'       => $ver,
		'in_footer' => $in_footer,
		'inline'    => '',
	);
	return true;
}
function wp_add_inline_script( $handle, $data, $position = 'after' ) {
	$GLOBALS['pv_scripts'][ $handle ]['inline'] .= $data;
	return true;
}

/* ------------------------------------------------------------------------- */

class WC_Order {
	public $id;
	public $status         = 'pending';
	public $total          = '25.00';
	public $currency       = 'USD';
	public $meta           = array();
	public $notes          = array();
	public $transaction_id = '';
	public $payment_method = 'payvify_crypto';
	public $order_key      = 'wc_order_testkey';
	public $saves          = 0;
	public $completions    = 0;
	public $date_created   = 0;
	public $created_via    = 'checkout';
	public $status_history = array();

	public function __construct( $id ) {
		$this->id           = (int) $id;
		$this->date_created = time();
	}
	public function get_id() {
		return $this->id;
	}
	public function get_status() {
		return $this->status;
	}
	public function has_status( $status ) {
		return in_array( $this->status, (array) $status, true );
	}
	public function is_paid() {
		return in_array( $this->status, array( 'processing', 'completed' ), true );
	}
	public function get_total() {
		return $this->total;
	}
	public function get_currency() {
		return $this->currency;
	}
	public function get_meta( $key, $single = true ) {
		return array_key_exists( $key, $this->meta ) ? $this->meta[ $key ] : '';
	}
	public function update_meta_data( $key, $value ) {
		$this->meta[ $key ] = $value;
	}
	public function delete_meta_data( $key ) {
		unset( $this->meta[ $key ] );
	}
	public function add_order_note( $note ) {
		$this->notes[] = $note;
		return count( $this->notes );
	}
	/** Like WooCommerce: sets the status, adds the note, saves. */
	public function update_status( $status, $note = '' ) {
		$this->status_history[] = $this->status . '>' . $status;
		$this->status           = $status;
		if ( '' !== $note ) {
			$this->notes[] = $note;
		}
		++$this->saves;
		return true;
	}
	public function get_created_via() {
		return $this->created_via;
	}
	public function save() {
		++$this->saves;
		return $this->id;
	}
	public function save_meta_data() {
		++$this->saves;
	}
	public function payment_complete( $transaction_id = '' ) {
		if ( $this->has_status( array( 'on-hold', 'pending', 'failed', 'cancelled' ) ) ) {
			$this->transaction_id = $transaction_id;
			$this->status         = 'processing';
			++$this->completions;
		}
		return true;
	}
	public function get_transaction_id() {
		return $this->transaction_id;
	}
	public function get_payment_method() {
		return $this->payment_method;
	}
	public function set_payment_method( $method ) {
		$this->payment_method = is_object( $method ) ? $method->id : (string) $method;
	}
	public function get_order_key() {
		return $this->order_key;
	}
	public function get_order_number() {
		return (string) $this->id;
	}
	public function get_checkout_order_received_url() {
		return 'http://shop.test/checkout/order-received/' . $this->id . '/?key=' . $this->order_key;
	}
	public function notes_containing( $text ) {
		return count(
			array_filter(
				$this->notes,
				function ( $n ) use ( $text ) {
					return false !== strpos( $n, $text );
				}
			)
		);
	}
}

function wc_get_order( $id ) {
	++$GLOBALS['pv_order_lookups'];
	return isset( $GLOBALS['pv_orders'][ (int) $id ] ) ? $GLOBALS['pv_orders'][ (int) $id ] : false;
}

function wc_get_orders( $args ) {
	$statuses = isset( $args['status'] ) ? (array) $args['status'] : array();
	$after    = isset( $args['date_created'] ) ? (int) ltrim( (string) $args['date_created'], '>' ) : 0;
	$out      = array();
	foreach ( $GLOBALS['pv_orders'] as $order ) {
		if ( $statuses && ! in_array( $order->status, $statuses, true ) ) {
			continue;
		}
		if ( isset( $args['payment_method'] ) && $order->payment_method !== $args['payment_method'] ) {
			continue;
		}
		if ( $order->date_created <= $after ) {
			continue;
		}
		$out[] = $order;
	}
	return array_slice( $out, 0, isset( $args['limit'] ) ? (int) $args['limit'] : 10 );
}

function pv_order( $id, array $props = array() ) {
	$order = new WC_Order( $id );
	foreach ( $props as $k => $v ) {
		$order->$k = $v;
	}
	$GLOBALS['pv_orders'][ $id ] = $order;
	return $order;
}

/* ------------------------------------------------------------------------- */

abstract class WC_Settings_API {
	public $plugin_id   = 'woocommerce_';
	public $id          = '';
	public $errors      = array();
	public $settings    = array();
	public $form_fields = array();

	public function get_form_fields() {
		return $this->form_fields;
	}
	public function init_settings() {
		$saved = get_option( $this->plugin_id . $this->id . '_settings', null );
		if ( is_array( $saved ) ) {
			$this->settings = $saved;
			return;
		}
		$this->settings = array();
		foreach ( $this->form_fields as $key => $field ) {
			$this->settings[ $key ] = isset( $field['default'] ) ? $field['default'] : '';
		}
	}
	public function get_option( $key, $empty_value = null ) {
		if ( ! isset( $this->settings[ $key ] ) ) {
			$this->settings[ $key ] = isset( $this->form_fields[ $key ]['default'] ) ? $this->form_fields[ $key ]['default'] : '';
		}
		if ( null !== $empty_value && '' === $this->settings[ $key ] ) {
			$this->settings[ $key ] = $empty_value;
		}
		return $this->settings[ $key ];
	}
	public function get_field_key( $key ) {
		return $this->plugin_id . $this->id . '_' . $key;
	}
	public function add_error( $error ) {
		$this->errors[] = $error;
	}
	public function process_admin_options() {
		$this->init_settings();
		foreach ( $this->form_fields as $key => $field ) {
			$type = isset( $field['type'] ) ? $field['type'] : 'text';
			if ( 'title' === $type ) {
				continue;
			}
			$value = isset( $_POST[ $this->get_field_key( $key ) ] ) ? $_POST[ $this->get_field_key( $key ) ] : null;
			if ( method_exists( $this, 'validate_' . $key . '_field' ) ) {
				$this->settings[ $key ] = $this->{'validate_' . $key . '_field'}( $key, $value );
			} elseif ( method_exists( $this, 'validate_' . $type . '_field' ) ) {
				$this->settings[ $key ] = $this->{'validate_' . $type . '_field'}( $key, $value );
			} else {
				$this->settings[ $key ] = null === $value ? '' : trim( stripslashes( (string) $value ) );
			}
		}
		return update_option( $this->plugin_id . $this->id . '_settings', $this->settings );
	}
	public function validate_checkbox_field( $key, $value ) {
		return null !== $value ? 'yes' : 'no';
	}
	public function generate_text_html( $key, $data ) {
		$type = isset( $data['type'] ) ? $data['type'] : 'text';
		return '<input type="' . esc_attr( $type ) . '" name="' . esc_attr( $this->get_field_key( $key ) ) . '" value="' . esc_attr( $this->get_option( $key ) ) . '" placeholder="' . esc_attr( isset( $data['placeholder'] ) ? $data['placeholder'] : '' ) . '"/>';
	}
	public function generate_password_html( $key, $data ) {
		$data['type'] = 'password';
		return $this->generate_text_html( $key, $data );
	}
}

abstract class WC_Payment_Gateway extends WC_Settings_API {
	public $enabled            = 'yes';
	public $title;
	public $description;
	public $method_title       = '';
	public $method_description = '';
	public $has_fields;
	public $supports           = array( 'products' );
	public $order_button_text;
	public $max_amount         = 0;
	public $icon;
	public $view_transaction_url = '';

	public function init_settings() {
		parent::init_settings();
		$this->enabled = ! empty( $this->settings['enabled'] ) && 'yes' === $this->settings['enabled'] ? 'yes' : 'no';
	}
	public function is_available() {
		return 'yes' === $this->enabled;
	}
	public function get_return_url( $order = null ) {
		return $order ? $order->get_checkout_order_received_url() : 'http://shop.test/checkout/order-received/';
	}
	public function get_title() {
		return $this->title;
	}
	public function get_description() {
		return $this->description;
	}
	public function admin_options() {
		echo '<table class="form-table"></table>';
	}
}

class PV_WC_Gateways {
	private $list = null;
	public function payment_gateways() {
		if ( null === $this->list ) {
			$this->list = array();
			foreach ( apply_filters( 'woocommerce_payment_gateways', array() ) as $class ) {
				$gateway                    = new $class();
				$this->list[ $gateway->id ] = $gateway;
			}
		}
		return $this->list;
	}
}

class PV_WC {
	public static $instance = null;
	public $version         = WC_VERSION;
	public $cart            = null;
	public $session;
	private $gateways;
	public function __construct() {
		$this->gateways = new PV_WC_Gateways();
		$this->session  = new stdClass();
	}
	public function payment_gateways() {
		return $this->gateways;
	}
	public function api_request_url( $request ) {
		return 'http://shop.test/?wc-api=' . $request;
	}
}

function WC() {
	if ( null === PV_WC::$instance ) {
		PV_WC::$instance = new PV_WC();
	}
	return PV_WC::$instance;
}

/**
 * Saves gateway settings and returns a fresh gateway instance.
 */
function pv_gateway( array $settings = array() ) {
	update_option(
		'woocommerce_payvify_crypto_settings',
		array_merge(
			array(
				'enabled'        => 'yes',
				'title'          => 'Pay with crypto',
				'description'    => 'Pay with crypto.',
				'api_key'        => pv_key(),
				'webhook_secret' => pv_secret(),
				'api_base_url'   => 'https://payvify.io',
				'coins'          => 'any',
				'debug'          => 'no',
			),
			$settings
		)
	);
	PV_WC::$instance = null;
	return Payvify_WC_Plugin::gateway();
}
