<?php
/**
 * Unit tests for plugins/easy-digital-downloads (Payvify for Easy Digital
 * Downloads 1.0.0).
 *
 *   docker run --rm -v "<repo>:/repo:ro" php:8.3-cli php /repo/scripts/plugin-tests/wordpress/unit/edd-unit.php
 */

require __DIR__ . '/lib.php';
require __DIR__ . '/edd-stubs.php';
require dirname( __DIR__, 4 ) . '/plugins/easy-digital-downloads/package/payvify-edd/payvify-edd.php';

do_action( 'plugins_loaded' );

/** A pending order with an open invoice. */
function pv_edd_order_with_invoice( $id = 101, array $props = array(), array $meta = array() ) {
	$order = pv_edd_order( $id, $props );
	$GLOBALS['pv_edd_meta'][ $id ] = array_merge(
		array(
			'_payvify_invoice_id'      => 'inv_00000000000000000001',
			'_payvify_payment_url'     => 'https://payvify.io/pay/inv_00000000000000000001',
			'_payvify_expires_at'      => pv_iso( time() + 1800 ),
			'_payvify_amount_currency' => strtoupper( $order->currency ),
			'_payvify_amount'          => $order->total,
			'_payvify_invoice_status'  => 'pending',
		),
		$meta
	);
	return $order;
}

function pv_edd_webhook( array $overrides = array(), $signature = null ) {
	$raw = pv_webhook_body( array_merge( array( 'requested_amount' => 15.0, 'base_amount' => 15.0, 'pay_amount' => '15.00' ), $overrides ) );
	return Payvify_EDD_Gateway::process_webhook( $raw, null === $signature ? pv_sign( $raw ) : $signature, time() );
}

pv_test(
	'the 22 network and coin pairs and pair parsing',
	function () {
		pv_same( 22, count( Payvify_EDD_Rules::rails() ), '22 pairs' );
		pv_same( 'any', array_keys( Payvify_EDD_Rules::coin_options() )[0], 'customer choice first' );
		pv_same( array( 'network' => 'solana', 'currency' => 'EURC' ), Payvify_EDD_Rules::parse_coins( 'solana:EURC' ), 'solana:EURC' );
		pv_same( null, Payvify_EDD_Rules::parse_coins( 'any' ), 'customer choice' );
		pv_same( null, Payvify_EDD_Rules::parse_coins( 'tron:BTC' ), 'unknown pair' );
		pv_same( Payvify_WC_Rules_Parity::rails(), Payvify_EDD_Rules::rails(), 'same pairs as the WooCommerce plugin' );
	}
);

pv_test(
	'settings sanitize: invalid or empty secrets keep the saved values; URL and coins are validated',
	function () {
		pv_edd_settings();
		$new = 'pvf_live_' . str_repeat( 'ef', 24 );
		$out = Payvify_EDD_Gateway::sanitize_settings(
			array(
				'payvify_api_key'        => 'pvf_live_nope',
				'payvify_webhook_secret' => '',
				'payvify_api_base'       => 'http://payvify.io',
				'payvify_coins'          => 'bsc:SOL',
			)
		);
		pv_same( pv_key(), $out['payvify_api_key'], 'invalid key keeps the saved key' );
		pv_same( pv_secret(), $out['payvify_webhook_secret'], 'empty secret keeps the saved secret' );
		pv_same( 'https://payvify.io', $out['payvify_api_base'], 'refused URL keeps the saved URL' );
		pv_same( 'any', $out['payvify_coins'], 'unknown pair becomes customer choice' );
		pv_same( 2, count( $GLOBALS['pv_settings_errors'] ), 'two errors' );
		pv_same( 'edd-notices', $GLOBALS['pv_settings_errors'][0][0], 'shown in the EDD notices' );
		$out = Payvify_EDD_Gateway::sanitize_settings( array( 'payvify_api_key' => ' ' . $new . ' ', 'payvify_api_base' => 'https://payvify.io/', 'payvify_coins' => 'bitcoin:BTC' ) );
		pv_same( $new, $out['payvify_api_key'], 'valid key saved trimmed' );
		pv_same( 'https://payvify.io', $out['payvify_api_base'], 'URL normalised' );
		pv_same( 'bitcoin:BTC', $out['payvify_coins'], 'pair saved' );
	}
);

pv_test(
	'the saved key and secret never appear in the settings page HTML',
	function () {
		pv_edd_settings();
		$field = '<input type="password" name="edd_settings[payvify_api_key]" value="' . pv_key() . '"/>';
		$html  = Payvify_EDD_Gateway::hide_saved_secrets( $field, array( 'id' => 'payvify_api_key', 'desc' => 'Starts with pvf_live_.' ) );
		$html .= Payvify_EDD_Gateway::hide_saved_secrets( 'x', array( 'id' => 'payvify_webhook_secret' ) );
		pv_assert( false === strpos( $html, pv_key() ) && false === strpos( $html, pv_secret() ), 'nothing secret printed' );
		pv_contains( 'name="edd_settings[payvify_api_key]" value=""', $html, 'empty field with the same name' );
		pv_contains( 'Saved. Leave empty to keep it', $html, 'says it is saved' );
		pv_same( 'other', Payvify_EDD_Gateway::hide_saved_secrets( 'other', array( 'id' => 'paypal_email' ) ), 'other fields untouched' );
	}
);

pv_test(
	'signature accept and reject; no order is looked up first',
	function () {
		pv_edd_settings();
		pv_edd_order_with_invoice();
		$raw = pv_webhook_body( array( 'status' => 'pending' ) );
		pv_same( 401, Payvify_EDD_Gateway::process_webhook( $raw, '', time() )[0], 'missing' );
		pv_same( 401, Payvify_EDD_Gateway::process_webhook( $raw, pv_sign( $raw, 'whsec_' . str_repeat( '9', 48 ) ), time() )[0], 'other secret' );
		pv_same( 401, Payvify_EDD_Gateway::process_webhook( 'garbage', 'sha256=00', time() )[0], 'garbage refused before parsing' );
		pv_same( 200, Payvify_EDD_Gateway::process_webhook( $raw, pv_sign( $raw ), time() )[0], 'correct' );
		pv_edd_settings( array( 'payvify_webhook_secret' => '' ) );
		pv_same( 401, Payvify_EDD_Gateway::process_webhook( $raw, pv_sign( $raw ), time() )[0], 'no secret configured: refused' );
	}
);

pv_test(
	'stale timestamp, invoice id mismatch and unknown orders are refused',
	function () {
		pv_edd_settings();
		pv_edd_order_with_invoice();
		pv_same( array( 400, 'Stale or missing timestamp' ), pv_edd_webhook( array( 'timestamp' => pv_iso( time() - 3600 ) ) ), 'stale' );
		pv_same( array( 400, 'Invoice does not belong to this order' ), pv_edd_webhook( array( 'invoice_id' => 'inv_99999999999999999999' ) ), 'mismatch' );
		pv_same( 404, pv_edd_webhook( array( 'order_id' => '77' ) )[0], 'unknown order' );
		pv_same( 'pending', edd_get_order( 101 )->status, 'unchanged' );
	}
);

pv_test(
	'paid: completed exactly once with the transaction id; the same webhook again is a no-op',
	function () {
		pv_edd_settings();
		$order = pv_edd_order_with_invoice();
		$tx    = '0x' . str_repeat( 'c3', 32 );
		pv_same( array( 200, 'Order marked paid' ), pv_edd_webhook(), 'paid' );
		pv_same( 'complete', $order->status, 'complete' );
		pv_same( $tx, $GLOBALS['pv_edd_tx'][101], 'transaction id stored' );
		pv_same( 1, pv_edd_notes( 101, 'Payvify payment confirmed: 15.00 USDC on Base. Transaction: ' . $tx ), 'note' );
		pv_same( array( 200, 'Payment already recorded' ), pv_edd_webhook(), 'again' );
		pv_same( 1, $GLOBALS['pv_edd_completions'][101], 'completed once' );
		pv_same( 1, pv_edd_notes( 101, 'Payvify payment confirmed' ), 'one note' );
	}
);

pv_test(
	'amount mismatch adds a note only; expired adds a note once; refunded orders are not changed',
	function () {
		pv_edd_settings();
		$order = pv_edd_order_with_invoice();
		pv_same( 'Amount mismatch recorded for manual review', pv_edd_webhook( array( 'requested_amount' => 14.0, 'base_amount' => 14.0 ) )[1], 'mismatch' );
		pv_same( 'pending', $order->status, 'still pending' );
		pv_same( 1, pv_edd_notes( 101, 'was for 14.00 USD but the order total is 15.00 USD' ), 'review note' );
		pv_same( 'Amount mismatch recorded for manual review', pv_edd_webhook( array( 'requested_amount' => 15.0, 'base_amount' => 13.0 ) )[1], 'USD base_amount must agree too' );
		pv_same( 'Expiry recorded', pv_edd_webhook( array( 'status' => 'expired' ) )[1], 'expired' );
		pv_edd_webhook( array( 'status' => 'expired' ) );
		pv_same( 1, pv_edd_notes( 101, 'Payvify invoice expired without payment' ), 'one expiry note' );

		$refunded = pv_edd_order_with_invoice( 102, array( 'status' => 'refunded' ), array( '_payvify_invoice_id' => 'inv_00000000000000000002' ) );
		pv_same( 'Order is not awaiting payment; recorded for manual review', pv_edd_webhook( array( 'order_id' => '102', 'invoice_id' => 'inv_00000000000000000002' ) )[1], 'refunded' );
		pv_same( 'refunded', $refunded->status, 'stays refunded' );
	}
);

pv_test(
	'currency: hidden at checkout for other currencies, refused at payment; EUR sent as EUR',
	function () {
		pv_edd_settings();
		$GLOBALS['pv_edd_currency'] = 'GBP';
		$gateways                   = array( 'payvify' => array(), 'manual' => array() );
		pv_same( array( 'manual' => array() ), Payvify_EDD_Gateway::filter_enabled_gateways( $gateways ), 'hidden for GBP' );
		pv_same( false, Payvify_EDD_Gateway::filter_gateway_active( true, 'payvify' ), 'inactive for GBP' );
		pv_same( true, Payvify_EDD_Gateway::filter_gateway_active( true, 'manual' ), 'other gateways untouched' );
		$result = Payvify_EDD_Gateway::start_payment( array( 'price' => 10, 'purchase_key' => 'k', 'user_email' => 'a@b.c' ) );
		pv_same( '', $result['redirect'], 'refused' );
		pv_same( 0, count( pv_requests( 'POST' ) ), 'no invoice' );

		$GLOBALS['pv_edd_currency'] = 'EUR';
		pv_same( $gateways, Payvify_EDD_Gateway::filter_enabled_gateways( $gateways ), 'shown for EUR' );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_eeeeeeeeeeeeeeeeeeee', 'order_id' => '501', 'payment_url' => 'https://payvify.io/pay/inv_eeeeeeeeeeeeeeeeeeee', 'expires_at' => pv_iso( time() + 1800 ) ) );
		$result = Payvify_EDD_Gateway::start_payment( array( 'price' => 9.5, 'purchase_key' => 'k1', 'user_email' => 'a@b.c' ) );
		pv_same( 'https://payvify.io/pay/inv_eeeeeeeeeeeeeeeeeeee', $result['redirect'], 'redirect' );
		$body = json_decode( pv_requests( 'POST' )[0]['args']['body'], true );
		pv_same( 'EUR', $body['amount_currency'], 'EUR' );
		pv_same( 9.5, $body['amount'], 'amount' );

		pv_edd_settings( array( 'payvify_api_key' => '' ) );
		pv_same( array( 'manual' => array() ), Payvify_EDD_Gateway::filter_enabled_gateways( $gateways ), 'hidden without a key' );
	}
);

pv_test(
	'start_payment records a pending order, creates the invoice and remembers it',
	function () {
		pv_edd_settings( array( 'payvify_coins' => 'litecoin:LTC' ) );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_ffffffffffffffffffff', 'order_id' => '501', 'payment_url' => 'https://payvify.io/pay/inv_ffffffffffffffffffff', 'expires_at' => pv_iso( time() + 1800 ) ) );
		$result = Payvify_EDD_Gateway::start_payment( array( 'price' => 15, 'purchase_key' => 'pk_1', 'user_email' => 'buyer@example.com', 'downloads' => array(), 'cart_details' => array() ) );
		$id     = $result['order_id'];
		pv_same( 'https://payvify.io/pay/inv_ffffffffffffffffffff', $result['redirect'], 'redirect' );
		pv_same( 'pending', $GLOBALS['pv_edd_last_build']['status'], 'order built as pending' );
		pv_same( 'payvify', $GLOBALS['pv_edd_last_build']['gateway'], 'gateway set' );
		pv_same( $id, EDD()->session->get( 'edd_resume_payment' ), 'resume session set' );
		$req  = pv_requests( 'POST' )[0];
		$body = json_decode( $req['args']['body'], true );
		pv_same( 'Payvify-EasyDigitalDownloads/1.0.0', $req['args']['user-agent'], 'user agent' );
		pv_same( pv_key(), $req['args']['headers']['X-Payvify-Key'], 'key header' );
		pv_same( (string) $id, $body['order_id'], 'order id' );
		pv_same( 15.0, (float) $body['amount'], 'amount' );
		pv_same( 'USD', $body['amount_currency'], 'currency' );
		pv_same( 'litecoin', $body['network'], 'network' );
		pv_same( 'LTC', $body['currency'], 'coin' );
		pv_same( 'http://shop.test/index.php?edd-listener=payvify', $body['callback_url'], 'listener URL' );
		pv_contains( 'payment-confirmation=payvify', $body['success_url'], 'confirmation page' );
		pv_contains( 'payment-id=' . $id, $body['success_url'], 'order id in the return URL' );
		pv_same( 'easy-digital-downloads', $body['metadata']['platform'], 'platform' );
		pv_same( '1.0.0', $body['metadata']['plugin_version'], 'plugin version' );
		pv_same( 'inv_ffffffffffffffffffff', edd_get_order_meta( $id, '_payvify_invoice_id', true ), 'invoice stored' );
		pv_same( 'USD', edd_get_order_meta( $id, '_payvify_amount_currency', true ), 'currency stored' );
		pv_assert( ! isset( $body['metadata']['replaces_invoice'] ), 'a first invoice replaces nothing' );
		pv_same( 1, pv_edd_notes( $id, 'Payvify invoice inv_ffffffffffffffffffff created for 15.00 USD (LTC on Litecoin)' ), 'created note' );
	}
);

pv_test(
	'an open invoice is reused; a failed request returns the short message',
	function () {
		pv_edd_settings();
		$order = pv_edd_order_with_invoice( 120 );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '120', 'status' => 'confirming' ) );
		pv_same( 'https://payvify.io/pay/inv_00000000000000000001', Payvify_EDD_Gateway::invoice_url_for_order( $order ), 'reused' );
		pv_same( 0, count( pv_requests( 'POST' ) ), 'no new invoice' );

		$GLOBALS['pv_http_log'] = array();
		pv_http_respond( 'POST /api/v1/invoices', 503, array( 'error' => 'Checkout is paused.', 'code' => 'CHECKOUT_PAUSED' ) );
		$result = Payvify_EDD_Gateway::start_payment( array( 'price' => 5, 'purchase_key' => 'pk_2', 'user_email' => 'x@y.z' ) );
		pv_same( 'We could not start the crypto payment. Please try again or choose another payment method.', $result['message'], 'customer message' );
		pv_same( 1, pv_edd_notes( $result['order_id'], 'HTTP 503 - Checkout is paused.' ), 'admin note has status and error' );
		pv_same( 'gateway_error', $GLOBALS['pv_edd_logs'][0][0], 'recorded as a gateway error' );
	}
);

pv_test(
	'process_purchase checks the gateway nonce and sends errors back to checkout',
	function () {
		pv_edd_settings();
		try {
			Payvify_EDD_Gateway::process_purchase( array( 'gateway_nonce' => 'forged' ) );
			pv_assert( false, 'must stop' );
		} catch ( PV_Redirect $r ) {
			pv_contains( 'die:Nonce verification has failed', $r->url, 'refused' );
		}
		pv_http_respond( 'POST /api/v1/invoices', 401, array( 'error' => 'Invalid API key.' ) );
		try {
			Payvify_EDD_Gateway::process_purchase( array( 'gateway_nonce' => 'nonce-edd-gateway', 'price' => 5, 'purchase_key' => 'pk_3', 'user_email' => 'x@y.z' ) );
		} catch ( PV_Redirect $r ) {
			pv_contains( 'payment-mode=payvify', $r->url, 'back to checkout' );
		}
		pv_contains( 'could not start the crypto payment', $GLOBALS['pv_edd_errors']['payvify_error'], 'error shown at checkout' );
	}
);

pv_test(
	'polling completes paid orders, skips old orders and never trusts plain http',
	function () {
		pv_edd_settings();
		$paid = pv_edd_order_with_invoice( 130 );
		$old  = pv_edd_order_with_invoice( 131, array( 'date_created' => gmdate( 'Y-m-d H:i:s', time() - 3 * DAY_IN_SECONDS ) ), array( '_payvify_invoice_id' => 'inv_00000000000000000131' ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '130', 'status' => 'paid', 'base_amount' => 15.0, 'tx_hash' => '0x' . str_repeat( 'b1', 32 ), 'network' => 'polygon', 'currency' => 'USDT', 'pay_amount' => '15.0000' ) );
		Payvify_EDD_Gateway::run_poll();
		pv_same( 'complete', $paid->status, 'paid' );
		pv_same( 1, count( pv_requests( 'GET' ) ), 'old order not checked' );
		pv_same( 'pending', $old->status, 'old order unchanged' );

		pv_edd_settings( array( 'payvify_api_base' => 'http://evil.example' ) );
		pv_edd_order_with_invoice( 132 );
		$GLOBALS['pv_http_log'] = array();
		Payvify_EDD_Gateway::run_poll();
		pv_same( 0, count( pv_requests( 'GET' ) ), 'untrusted URL never asked' );
	}
);

pv_test(
	'return page: only the buyer (session or receipt hash) triggers a check',
	function () {
		pv_edd_settings();
		$order = pv_edd_order_with_invoice( 140 );
		$_GET  = array( 'payment-confirmation' => 'payvify', 'payment-id' => '140' );
		pv_same( null, Payvify_EDD_Gateway::confirmation_order(), 'stranger' );
		$_GET['order'] = 'forged';
		pv_same( null, Payvify_EDD_Gateway::confirmation_order(), 'forged hash' );
		$_GET['order'] = $order->get_receipt_hash();
		pv_same( 140, Payvify_EDD_Gateway::confirmation_order()->id, 'valid receipt hash' );
		pv_same( 'key_abc', $GLOBALS['pv_edd_purchase']['purchase_key'], 'purchase session restored' );
		unset( $_GET['order'] );
		pv_same( 140, Payvify_EDD_Gateway::confirmation_order()->id, 'purchase session' );

		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '140', 'status' => 'pending' ) );
		Payvify_EDD_Gateway::check_on_return();
		Payvify_EDD_Gateway::check_on_return();
		pv_same( 1, count( pv_requests( 'GET' ) ), 'throttled to one check' );
		$html = Payvify_EDD_Gateway::confirmation_content( '<p>receipt</p>' );
		pv_contains( 'have not received confirmation', $html, 'waiting message' );
		pv_contains( 'Return to the payment page', $html, 'link back while open' );
	}
);

pv_test(
	'Test connection maps 400, 401, 403 and anything else',
	function () {
		pv_same( 'Connected. Payvify accepted the API key.', Payvify_EDD_Gateway::test_connection_message( 400 ), '400' );
		pv_contains( 'refused the API key', Payvify_EDD_Gateway::test_connection_message( 401 ), '401' );
		pv_contains( 'suspended', Payvify_EDD_Gateway::test_connection_message( 403 ), '403' );
		pv_contains( 'could not be reached', Payvify_EDD_Gateway::test_connection_message( 0 ), 'unreachable' );
		pv_contains( 'could not be reached', Payvify_EDD_Gateway::test_connection_message( 429 ), '429' );
		pv_edd_settings();
		$_POST = array( 'nonce' => 'nonce-payvify_edd_test_connection' );
		pv_http_respond( 'POST /api/v1/invoices', 400, array( 'error' => 'Validation failed' ) );
		try {
			Payvify_EDD_Gateway::ajax_test_connection();
		} catch ( PV_Json_Response $r ) {
			pv_same( true, $r->success, 'connected' );
		}
	}
);

pv_test(
	'cron: the interval exists at activation; deactivation clears it',
	function () {
		foreach ( $GLOBALS['pv_activation'] as $cb ) {
			call_user_func( $cb );
		}
		pv_same( 'payvify_edd_ten_minutes', $GLOBALS['pv_cron']['payvify_edd_poll_invoices']['recurrence'], 'scheduled' );
		foreach ( $GLOBALS['pv_deactivation'] as $cb ) {
			call_user_func( $cb );
		}
		pv_same( false, wp_next_scheduled( 'payvify_edd_poll_invoices' ), 'cleared' );
		Payvify_EDD_Gateway::ensure_cron();
		pv_assert( false !== wp_next_scheduled( 'payvify_edd_poll_invoices' ), 'self-healed' );
	}
);


pv_test(
	'200 and 201 are both accepted; a 200 for an invoice not stored yet gets an "already open" note, never "created"',
	function () {
		pv_edd_settings();
		$order = pv_edd_order( 150 );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_a1a1a1a1a1a1a1a1a1a1', 'order_id' => '150', 'payment_url' => 'https://payvify.io/pay/inv_a1a1a1a1a1a1a1a1a1a1', 'expires_at' => pv_iso( time() + 1500 ) ) );
		pv_same( 'https://payvify.io/pay/inv_a1a1a1a1a1a1a1a1a1a1', Payvify_EDD_Gateway::invoice_url_for_order( $order ), 'sent to it' );
		pv_same( 'inv_a1a1a1a1a1a1a1a1a1a1', edd_get_order_meta( 150, '_payvify_invoice_id', true ), 'bound' );
		pv_same( 0, pv_edd_notes( 150, 'created' ), 'no "created" note' );
		pv_same( 1, pv_edd_notes( 150, 'Payvify invoice inv_a1a1a1a1a1a1a1a1a1a1 for 15.00 USD (customer chooses the coin) was already open for this order and is used again.' ), 'already-open note' );
	}
);

pv_test(
	'an invoice about to expire is replaced (the request names it); a 200 handing back the stored invoice changes nothing',
	function () {
		pv_edd_settings();
		$order = pv_edd_order_with_invoice( 151 );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '151', 'status' => 'pending', 'expires_at' => pv_iso( time() + 90 ) ) );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_b2b2b2b2b2b2b2b2b2b2', 'order_id' => '151', 'payment_url' => 'https://payvify.io/pay/inv_b2b2b2b2b2b2b2b2b2b2', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'https://payvify.io/pay/inv_b2b2b2b2b2b2b2b2b2b2', Payvify_EDD_Gateway::invoice_url_for_order( $order ), 'new invoice' );
		$body = json_decode( pv_requests( 'POST' )[0]['args']['body'], true );
		pv_same( 'inv_00000000000000000001', $body['metadata']['replaces_invoice'], 'names the invoice it replaces' );
		pv_same( 'inv_00000000000000000001', edd_get_order_meta( 151, '_payvify_previous_invoices', true )[0]['id'], 'old one still recognised' );
		pv_same( 1, pv_edd_notes( 151, 'Payvify invoice inv_b2b2b2b2b2b2b2b2b2b2 created' ), 'created note' );

		$same = pv_edd_order_with_invoice( 152, array(), array( '_payvify_expires_at' => pv_iso( time() + 60 ) ) );
		$before = $GLOBALS['pv_edd_meta'][152];
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '152', 'status' => 'pending' ) );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '152', 'payment_url' => 'https://payvify.io/pay/inv_00000000000000000001', 'expires_at' => pv_iso( time() + 60 ) ) );
		pv_same( 'https://payvify.io/pay/inv_00000000000000000001', Payvify_EDD_Gateway::invoice_url_for_order( $same ), 'sent to the stored invoice' );
		pv_same( $before, $GLOBALS['pv_edd_meta'][152], 'nothing changed' );
		pv_same( 0, count( isset( $GLOBALS['pv_edd_notes'][152] ) ? $GLOBALS['pv_edd_notes'][152] : array() ), 'no note' );
	}
);

pv_test(
	'an answer for another order or another shop is never bound to the order',
	function () {
		pv_edd_settings();
		$order = pv_edd_order( 153 );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_c3c3c3c3c3c3c3c3c3c3', 'order_id' => '77', 'payment_url' => 'https://payvify.io/pay/inv_c3c3c3c3c3c3c3c3c3c3', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( '', Payvify_EDD_Gateway::invoice_url_for_order( $order ), 'refused' );
		pv_same( '', edd_get_order_meta( 153, '_payvify_invoice_id', true ), 'nothing stored' );
		pv_same( 1, pv_edd_notes( 153, 'it is the invoice of order 77, not 153' ), 'reason noted' );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_c3c3c3c3c3c3c3c3c3c3', 'order_id' => '153', 'metadata' => array( 'platform' => 'woocommerce' ), 'payment_url' => 'https://payvify.io/pay/inv_c3c3c3c3c3c3c3c3c3c3', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( '', Payvify_EDD_Gateway::invoice_url_for_order( $order ), 'another plugin on the same key is refused' );
		pv_same( 1, pv_edd_notes( 153, 'its platform is woocommerce, not easy-digital-downloads' ), 'platform named' );
	}
);

/** The WooCommerce pairs, read from its source so the two plugins stay in step. */
final class Payvify_WC_Rules_Parity {
	public static function rails() {
		$src = file_get_contents( dirname( __DIR__, 4 ) . '/plugins/woocommerce/package/payvify-woocommerce/payvify-woocommerce.php' );
		preg_match_all( "/'([a-z]+:[A-Z]+)'\\s*=>\\s*'([^']+)'/", $src, $m );
		return array_combine( $m[1], $m[2] );
	}
}

pv_run( 'Payvify for Easy Digital Downloads unit tests' );
