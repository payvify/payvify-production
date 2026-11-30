<?php
/**
 * Commands that e2e.mjs runs inside a real WordPress:
 *
 *   wp eval-file /repo/scripts/plugin-tests/wordpress/e2e/cmd.php <command> '<json>'
 *
 * Each command prints one line "PVJSON:<json>". Test data only: run it against
 * the throwaway Docker WordPress created by e2e.mjs, never a real store.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$pv_cmd = isset( $args[0] ) ? (string) $args[0] : '';
$pv_in  = isset( $args[1] ) ? json_decode( (string) $args[1], true ) : array();
$pv_in  = is_array( $pv_in ) ? $pv_in : array();

function pv_out( $data ) {
	echo 'PVJSON:' . wp_json_encode( $data ) . "\n";
}

function pv_wc_session() {
	if ( function_exists( 'WC' ) && WC() && empty( WC()->session ) && class_exists( 'WC_Session_Handler' ) ) {
		WC()->session = new WC_Session_Handler();
		WC()->session->init();
	}
}

function pv_wc_order_info( $order_id ) {
	$order = wc_get_order( (int) $order_id );
	if ( ! $order ) {
		return array( 'found' => false );
	}
	$meta = array();
	foreach ( $order->get_meta_data() as $m ) {
		$data = $m->get_data();
		if ( 0 === strpos( $data['key'], '_payvify_' ) ) {
			$meta[ $data['key'] ] = $data['value'];
		}
	}
	$notes = array();
	foreach ( wc_get_order_notes( array( 'order_id' => $order->get_id() ) ) as $note ) {
		$notes[] = $note->content;
	}
	return array(
		'found'          => true,
		'id'             => $order->get_id(),
		'status'         => $order->get_status(),
		'total'          => $order->get_total(),
		'currency'       => $order->get_currency(),
		'transaction_id' => $order->get_transaction_id(),
		'payment_method' => $order->get_payment_method(),
		'key'            => $order->get_order_key(),
		'received_url'   => $order->get_checkout_order_received_url(),
		'meta'           => $meta,
		'notes'          => $notes,
	);
}

function pv_edd_order_info( $order_id ) {
	$order = edd_get_order( (int) $order_id );
	if ( ! $order ) {
		return array( 'found' => false );
	}
	$meta = array();
	foreach ( array( '_payvify_invoice_id', '_payvify_payment_url', '_payvify_expires_at', '_payvify_amount_currency', '_payvify_amount', '_payvify_invoice_status', '_payvify_tx_hash', '_payvify_paid_invoice_id', '_payvify_network', '_payvify_previous_invoices' ) as $key ) {
		$meta[ $key ] = edd_get_order_meta( $order->id, $key, true );
	}
	$notes = array();
	foreach ( edd_get_notes( array( 'object_id' => $order->id, 'object_type' => 'order', 'number' => 100 ) ) as $note ) {
		$notes[] = $note->content;
	}
	return array(
		'found'          => true,
		'id'             => (int) $order->id,
		'status'         => $order->status,
		'total'          => $order->total,
		'currency'       => $order->currency,
		'gateway'        => $order->gateway,
		'transaction_id' => $order->get_transaction_id(),
		'receipt_hash'   => method_exists( $order, 'get_receipt_hash' ) ? $order->get_receipt_hash() : '',
		'meta'           => $meta,
		'notes'          => $notes,
	);
}

switch ( $pv_cmd ) {
	case 'versions':
		pv_out(
			array(
				'wordpress'   => get_bloginfo( 'version' ),
				'woocommerce' => defined( 'WC_VERSION' ) ? WC_VERSION : '',
				'edd'         => defined( 'EDD_VERSION' ) ? EDD_VERSION : '',
				'php'         => PHP_VERSION,
				'payvify_wc'  => defined( 'PAYVIFY_WC_VERSION' ) ? PAYVIFY_WC_VERSION : '',
				'payvify_edd' => defined( 'PAYVIFY_EDD_VERSION' ) ? PAYVIFY_EDD_VERSION : '',
			)
		);
		break;

	case 'setup-wc':
		update_option( 'woocommerce_currency', isset( $pv_in['currency'] ) ? $pv_in['currency'] : 'USD' );
		update_option( 'woocommerce_coming_soon', 'no' );
		update_option( 'woocommerce_store_address', '1 Test Street' );
		update_option( 'woocommerce_store_city', 'Berlin' );
		update_option( 'woocommerce_store_postcode', '10115' );
		update_option( 'woocommerce_default_country', 'DE' );
		update_option( 'woocommerce_enable_guest_checkout', 'yes' );
		update_option( 'woocommerce_calc_taxes', 'no' );
		if ( isset( $pv_in['key'] ) ) {
			update_option(
				'woocommerce_payvify_crypto_settings',
				array(
					'enabled'        => 'yes',
					'title'          => 'Pay with crypto',
					'description'    => "Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant's wallet.",
					'api_key'        => $pv_in['key'],
					'webhook_secret' => $pv_in['secret'],
					'api_base_url'   => $pv_in['base'],
					'coins'          => isset( $pv_in['coins'] ) ? $pv_in['coins'] : 'any',
					'debug'          => 'yes',
				)
			);
		}
		if ( wc_get_page_id( 'checkout' ) < 1 || ! get_post( wc_get_page_id( 'checkout' ) ) ) {
			WC_Install::create_pages();
		}
		$products = wc_get_products( array( 'name' => 'Payvify test product', 'limit' => 1 ) );
		if ( $products ) {
			$product = $products[0];
		} else {
			$product = new WC_Product_Simple();
			$product->set_name( 'Payvify test product' );
			$product->set_regular_price( '25.00' );
			$product->set_virtual( true );
			$product->set_status( 'publish' );
			$product->save();
		}
		$checkout = wc_get_page_id( 'checkout' );
		pv_out(
			array(
				'product_id'        => $product->get_id(),
				'checkout_page'     => $checkout,
				'checkout_url'      => wc_get_checkout_url(),
				'checkout_is_block' => has_block( 'woocommerce/checkout', $checkout ),
				'currency'          => get_woocommerce_currency(),
			)
		);
		break;

	case 'wc-blocks':
		$registry   = \Automattic\WooCommerce\Blocks\Package::container()->get( \Automattic\WooCommerce\Blocks\Payments\PaymentMethodRegistry::class );
		$active     = $registry->get_all_active_registered();
		$compatible = array();
		foreach ( array( 'custom_order_tables', 'cart_checkout_blocks' ) as $feature ) {
			$list                   = \Automattic\WooCommerce\Utilities\FeaturesUtil::get_compatible_plugins_for_feature( $feature, true );
			$compatible[ $feature ] = in_array( 'payvify-woocommerce/payvify-woocommerce.php', isset( $list['compatible'] ) ? $list['compatible'] : array(), true );
		}
		$gateway = WC()->payment_gateways()->payment_gateways()['payvify_crypto'];
		pv_out(
			array(
				'registered'    => $registry->is_registered( 'payvify_crypto' ),
				'active'        => isset( $active['payvify_crypto'] ),
				'compatible'    => $compatible,
				'hpos'          => class_exists( '\Automattic\WooCommerce\Utilities\OrderUtil' ) && \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled(),
				'available'     => $gateway->is_available(),
				'webhook_url'   => $gateway->webhook_url(),
				'cron_next'     => wp_next_scheduled( 'payvify_wc_poll_invoices' ),
				'cron_schedule' => wp_get_schedule( 'payvify_wc_poll_invoices' ),
			)
		);
		break;

	case 'wc-forget-invoice':
		// Test only: the shop never stored the answer of its first request (a lost answer).
		$order = wc_get_order( (int) $pv_in['order_id'] );
		foreach ( array( '_payvify_invoice_id', '_payvify_payment_url', '_payvify_expires_at', '_payvify_amount_currency', '_payvify_amount', '_payvify_invoice_status', '_payvify_invoice_created_at' ) as $key ) {
			$order->delete_meta_data( $key );
		}
		$order->save();
		pv_out( pv_wc_order_info( $order->get_id() ) );
		break;

	case 'wc-run-cleanup':
		// WooCommerce's own unpaid-order cleanup (Hold stock), with the given orders last
		// changed two hours ago so they are past the 60-minute hold.
		global $wpdb;
		update_option( 'woocommerce_manage_stock', 'yes' );
		update_option( 'woocommerce_hold_stock_minutes', '60' );
		$ids  = array_map( 'intval', (array) $pv_in['order_ids'] );
		$then = gmdate( 'Y-m-d H:i:s', time() - 2 * HOUR_IN_SECONDS );
		$list = implode( ',', $ids );
		if ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->prefix . 'wc_orders' ) ) ) {
			$wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->prefix}wc_orders SET date_updated_gmt = %s WHERE id IN ($list)", $then ) ); // phpcs:ignore
		}
		$wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->posts} SET post_modified = %s, post_modified_gmt = %s WHERE ID IN ($list)", $then, $then ) ); // phpcs:ignore
		wp_cache_flush();
		wc_cancel_unpaid_orders();
		$out = array();
		foreach ( $ids as $id ) {
			$out[ $id ] = pv_wc_order_info( $id );
		}
		pv_out( $out );
		break;

	case 'wc-create-order':
		$order = wc_create_order();
		$order->add_product( wc_get_product( (int) $pv_in['product_id'] ), isset( $pv_in['qty'] ) ? (int) $pv_in['qty'] : 1 );
		$order->set_billing_first_name( 'Test' );
		$order->set_billing_last_name( 'Buyer' );
		$order->set_billing_email( 'buyer@example.com' );
		$order->set_billing_country( 'DE' );
		$order->set_payment_method( 'payvify_crypto' );
		$order->set_payment_method_title( 'Pay with crypto' );
		$order->set_currency( isset( $pv_in['currency'] ) ? $pv_in['currency'] : get_woocommerce_currency() );
		// Like an order placed at checkout (WooCommerce's unpaid-order cleanup only looks at those).
		$order->set_created_via( isset( $pv_in['created_via'] ) ? $pv_in['created_via'] : 'checkout' );
		$order->calculate_totals();
		$order->set_status( 'pending' );
		$order->save();
		pv_out( pv_wc_order_info( $order->get_id() ) );
		break;

	case 'wc-pay':
		pv_wc_session();
		$gateway = WC()->payment_gateways()->payment_gateways()['payvify_crypto'];
		$result  = $gateway->process_payment( (int) $pv_in['order_id'] );
		pv_out( array( 'result' => $result, 'order' => pv_wc_order_info( (int) $pv_in['order_id'] ) ) );
		break;

	case 'wc-order':
		pv_out( pv_wc_order_info( (int) $pv_in['order_id'] ) );
		break;

	case 'wc-set-status':
		$order = wc_get_order( (int) $pv_in['order_id'] );
		$order->set_status( $pv_in['status'] );
		$order->save();
		pv_out( pv_wc_order_info( (int) $pv_in['order_id'] ) );
		break;

	case 'wc-available':
		WC()->payment_gateways()->init();
		$gateway = WC()->payment_gateways()->payment_gateways()['payvify_crypto'];
		pv_out( array( 'available' => $gateway->is_available(), 'currency' => get_woocommerce_currency() ) );
		break;

	case 'setup-edd':
		edd_update_option( 'currency', isset( $pv_in['currency'] ) ? $pv_in['currency'] : 'USD' );
		edd_update_option( 'gateways', array( 'payvify' => '1' ) );
		edd_update_option( 'default_gateway', 'payvify' );
		if ( isset( $pv_in['key'] ) ) {
			edd_update_option( 'payvify_api_key', $pv_in['key'] );
			edd_update_option( 'payvify_webhook_secret', $pv_in['secret'] );
			edd_update_option( 'payvify_api_base', $pv_in['base'] );
			edd_update_option( 'payvify_coins', isset( $pv_in['coins'] ) ? $pv_in['coins'] : 'any' );
			edd_update_option( 'payvify_debug', '1' );
		}
		$found = get_posts( array( 'post_type' => 'download', 'title' => 'Payvify test download', 'post_status' => 'publish', 'numberposts' => 1 ) );
		if ( $found ) {
			$download_id = $found[0]->ID;
		} else {
			$download_id = wp_insert_post( array( 'post_type' => 'download', 'post_title' => 'Payvify test download', 'post_status' => 'publish' ) );
			update_post_meta( $download_id, 'edd_price', '15.00' );
		}
		pv_out(
			array(
				'download_id'       => $download_id,
				'purchase_page'     => (int) edd_get_option( 'purchase_page' ),
				'checkout_url'      => edd_get_checkout_uri(),
				'confirmation_page' => (int) edd_get_option( 'confirmation_page' ),
				'webhook_url'       => Payvify_EDD_Gateway::webhook_url(),
				'enabled'           => array_keys( edd_get_enabled_payment_gateways() ),
				'cron_next'         => wp_next_scheduled( 'payvify_edd_poll_invoices' ),
			)
		);
		break;

	case 'edd-start':
		$download_id = (int) $pv_in['download_id'];
		$price       = isset( $pv_in['price'] ) ? (float) $pv_in['price'] : 15.0;
		$item        = array(
			'id'       => $download_id,
			'options'  => array(),
			'quantity' => 1,
		);
		$purchase    = array(
			'downloads'     => array( $item ),
			'price'         => $price,
			'subtotal'      => $price,
			'tax'           => 0,
			'discount'      => 0,
			'purchase_key'  => strtolower( md5( uniqid( 'pv', true ) ) ),
			'user_email'    => 'buyer@example.com',
			'user_info'     => array(
				'id'         => 0,
				'email'      => 'buyer@example.com',
				'first_name' => 'Test',
				'last_name'  => 'Buyer',
				'discount'   => 'none',
				'address'    => array(),
			),
			'cart_details'  => array(
				array(
					'name'        => 'Payvify test download',
					'id'          => $download_id,
					'item_number' => $item,
					'item_price'  => $price,
					'quantity'    => 1,
					'discount'    => 0,
					'subtotal'    => $price,
					'tax'         => 0,
					'fees'        => array(),
					'price'       => $price,
				),
			),
			'gateway'       => 'payvify',
			'gateway_nonce' => wp_create_nonce( 'edd-gateway' ),
		);
		$result      = Payvify_EDD_Gateway::start_payment( $purchase );
		$result['order'] = $result['order_id'] ? pv_edd_order_info( $result['order_id'] ) : null;
		pv_out( $result );
		break;

	case 'edd-order':
		pv_out( pv_edd_order_info( (int) $pv_in['order_id'] ) );
		break;

	case 'edd-forget-invoice':
		// Test only: the shop never stored the answer of its first request (a lost answer).
		foreach ( array( '_payvify_invoice_id', '_payvify_payment_url', '_payvify_expires_at', '_payvify_amount_currency', '_payvify_amount', '_payvify_invoice_status' ) as $key ) {
			edd_delete_order_meta( (int) $pv_in['order_id'], $key );
		}
		pv_out( pv_edd_order_info( (int) $pv_in['order_id'] ) );
		break;

	case 'edd-invoice-url':
		// The customer starts the payment of this order again.
		$order = edd_get_order( (int) $pv_in['order_id'] );
		pv_out( array( 'url' => Payvify_EDD_Gateway::invoice_url_for_order( $order ), 'order' => pv_edd_order_info( (int) $pv_in['order_id'] ) ) );
		break;

	default:
		pv_out( array( 'error' => 'unknown command ' . $pv_cmd ) );
}
