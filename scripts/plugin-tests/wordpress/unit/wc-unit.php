<?php
/**
 * Unit tests for plugins/woocommerce (Payvify for WooCommerce 2.0.0).
 *
 *   docker run --rm -v "<repo>:/repo:ro" php:8.3-cli php /repo/scripts/plugin-tests/wordpress/unit/wc-unit.php
 *
 * or `node scripts/plugin-tests/wordpress/run-unit.mjs` for PHP 8.3 and 7.4.
 */

require __DIR__ . '/lib.php';
require __DIR__ . '/wc-stubs.php';
require dirname( __DIR__, 4 ) . '/plugins/woocommerce/package/payvify-woocommerce/payvify-woocommerce.php';

do_action( 'plugins_loaded' );
do_action( 'woocommerce_blocks_loaded' );

/** Builds a pending USD order with an open invoice. */
function pv_wc_order_with_invoice( $id = 101, array $props = array(), array $meta = array() ) {
	$order       = pv_order( $id, $props );
	$order->meta = array_merge(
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

function pv_wc_webhook( $gateway, array $overrides = array(), $signature = null, $now = null ) {
	$raw = pv_webhook_body( $overrides );
	return $gateway->process_webhook( $raw, null === $signature ? pv_sign( $raw ) : $signature, null === $now ? time() : $now );
}

/* ------------------------------------------------------------------------- */
/* Pairs and settings                                                         */
/* ------------------------------------------------------------------------- */

pv_test(
	'the 22 network and coin pairs are offered, customer choice first',
	function () {
		$rails = Payvify_WC_Rules::rails();
		pv_same( 22, count( $rails ), '22 pairs' );
		pv_same( 'USDT on TRON (TRC-20)', $rails['tron:USDT'], 'TRON label' );
		$options = Payvify_WC_Rules::coin_options();
		pv_same( 'any', array_keys( $options )[0], 'customer choice is the first option' );
		pv_same( 23, count( $options ), '22 pairs + customer choice' );
	}
);

pv_test(
	'pair parsing splits network and currency and refuses unknown pairs',
	function () {
		pv_same( array( 'network' => 'base', 'currency' => 'USDC' ), Payvify_WC_Rules::parse_coins( 'base:USDC' ), 'base:USDC' );
		pv_same( array( 'network' => 'dogecoin', 'currency' => 'DOGE' ), Payvify_WC_Rules::parse_coins( 'dogecoin:DOGE' ), 'dogecoin' );
		pv_same( null, Payvify_WC_Rules::parse_coins( 'any' ), 'customer choice sends nothing' );
		pv_same( null, Payvify_WC_Rules::parse_coins( 'base:BTC' ), 'BTC is not on Base' );
		pv_same( null, Payvify_WC_Rules::parse_coins( array( 'base:USDC' ) ), 'non-string' );
		pv_same( 'any', Payvify_WC_Rules::sanitize_coins( 'polygon:ETH' ), 'unknown pair falls back to customer choice' );
		pv_same( 'tron:TRX', Payvify_WC_Rules::sanitize_coins( ' tron:TRX ' ), 'trimmed' );
	}
);

pv_test(
	'API key, webhook secret and Payvify URL formats',
	function () {
		pv_assert( Payvify_WC_Rules::is_valid_api_key( pv_key() ), 'valid key' );
		pv_assert( ! Payvify_WC_Rules::is_valid_api_key( 'pvf_live_' . str_repeat( 'A', 48 ) ), 'uppercase hex refused' );
		pv_assert( ! Payvify_WC_Rules::is_valid_api_key( 'pvf_live_' . str_repeat( 'a', 47 ) ), '47 characters refused' );
		pv_assert( ! Payvify_WC_Rules::is_valid_api_key( 'pvf_test_' . str_repeat( 'a', 48 ) ), 'other prefix refused' );
		pv_assert( Payvify_WC_Rules::is_valid_webhook_secret( pv_secret() ), 'valid secret' );
		pv_assert( ! Payvify_WC_Rules::is_valid_webhook_secret( 'whsec_' . str_repeat( 'g', 48 ) ), 'non-hex refused' );
		pv_same( 'https://payvify.io', Payvify_WC_Rules::normalize_api_base( '' ), 'empty is the default' );
		pv_same( 'https://payvify.io', Payvify_WC_Rules::normalize_api_base( ' https://payvify.io/ ' ), 'trailing slash stripped' );
		pv_same( 'https://pay.example.com/sub', Payvify_WC_Rules::normalize_api_base( 'https://pay.example.com/sub/' ), 'path kept' );
		pv_same( '', Payvify_WC_Rules::normalize_api_base( 'http://payvify.io' ), 'plain http refused' );
		pv_same( 'http://host.docker.internal:4101', Payvify_WC_Rules::normalize_api_base( 'http://host.docker.internal:4101/' ), 'local test host allowed' );
		pv_same( 'http://localhost:3000', Payvify_WC_Rules::normalize_api_base( 'http://localhost:3000' ), 'localhost allowed' );
		pv_same( '', Payvify_WC_Rules::normalize_api_base( 'https://user:pw@payvify.io' ), 'credentials refused' );
		pv_same( '', Payvify_WC_Rules::normalize_api_base( 'https://payvify.io/?x=1' ), 'query refused' );
		pv_same( '', Payvify_WC_Rules::normalize_api_base( 'javascript:alert(1)' ), 'other scheme refused' );
		pv_assert( ! Payvify_WC_Rules::is_trusted_api_base( 'http://evil.example' ), 'http elsewhere is not trusted' );
	}
);

pv_test(
	'settings validation: bad values keep the saved ones, empty secrets keep the saved ones',
	function () {
		$gateway = pv_gateway();
		$old_key = pv_key();
		$new_key = 'pvf_live_' . str_repeat( 'cd', 24 );
		$prefix  = 'woocommerce_payvify_crypto_';

		$_POST = array(
			$prefix . 'enabled'        => '1',
			$prefix . 'title'          => 'Crypto',
			$prefix . 'description'    => 'Pay in crypto',
			$prefix . 'api_key'        => 'pvf_live_short',
			$prefix . 'webhook_secret' => '',
			$prefix . 'coins'          => 'base:BTC',
			$prefix . 'api_base_url'   => 'http://payvify.io',
		);
		$gateway->process_admin_options();
		$saved = get_option( 'woocommerce_payvify_crypto_settings' );
		pv_same( $old_key, $saved['api_key'], 'invalid key keeps the saved key' );
		pv_same( pv_secret(), $saved['webhook_secret'], 'empty secret keeps the saved secret' );
		pv_same( 'any', $saved['coins'], 'invalid pair becomes customer choice' );
		pv_same( 'https://payvify.io', $saved['api_base_url'], 'refused URL keeps the saved URL' );
		pv_same( 2, count( $GLOBALS['pv_admin_errors'] ), 'two errors shown (key, URL)' );
		pv_contains( 'API key was not saved', $GLOBALS['pv_admin_errors'][0], 'key error text' );

		$_POST[ $prefix . 'api_key' ]      = $new_key;
		$_POST[ $prefix . 'coins' ]        = 'solana:USDC';
		$_POST[ $prefix . 'api_base_url' ] = 'https://payvify.io/';
		$gateway->process_admin_options();
		$saved = get_option( 'woocommerce_payvify_crypto_settings' );
		pv_same( $new_key, $saved['api_key'], 'valid key saved' );
		pv_same( 'solana:USDC', $saved['coins'], 'pair saved' );
		pv_same( 'https://payvify.io', $saved['api_base_url'], 'URL normalised' );
	}
);

pv_test(
	'the saved key and secret never appear in the settings page HTML',
	function () {
		$gateway = pv_gateway();
		$html    = $gateway->generate_password_html( 'api_key', array( 'title' => 'API key', 'placeholder' => 'pvf_live_...' ) );
		$html   .= $gateway->generate_password_html( 'webhook_secret', array( 'title' => 'Webhook secret' ) );
		pv_assert( false === strpos( $html, pv_key() ), 'key not printed' );
		pv_assert( false === strpos( $html, pv_secret() ), 'secret not printed' );
		pv_contains( 'Saved. Leave empty to keep it', $html, 'placeholder says it is saved' );
		pv_same( pv_key(), $gateway->api_key, 'the key itself is untouched' );
		pv_same( pv_key(), $gateway->settings['api_key'], 'settings restored after rendering' );
	}
);

/* ------------------------------------------------------------------------- */
/* Webhook                                                                    */
/* ------------------------------------------------------------------------- */

pv_test(
	'signature: accepted when correct, refused (401) when missing, wrong or for another body',
	function () {
		$gateway = pv_gateway();
		pv_wc_order_with_invoice();
		$raw = pv_webhook_body( array( 'status' => 'pending' ) );
		pv_same( 401, $gateway->process_webhook( $raw, '', time() )[0], 'missing signature' );
		pv_same( 401, $gateway->process_webhook( $raw, 'sha256=' . str_repeat( '0', 64 ), time() )[0], 'wrong signature' );
		pv_same( 401, $gateway->process_webhook( $raw, pv_sign( $raw, 'whsec_' . str_repeat( 'f', 48 ) ), time() )[0], 'signed with another secret' );
		pv_same( 401, $gateway->process_webhook( $raw . ' ', pv_sign( $raw ), time() )[0], 'body changed after signing' );
		pv_same( 401, $gateway->process_webhook( $raw, hash_hmac( 'sha256', $raw, pv_secret() ), time() )[0], 'missing sha256= prefix' );
		pv_same( 200, $gateway->process_webhook( $raw, pv_sign( $raw ), time() )[0], 'correct signature' );
		pv_same( 200, $gateway->process_webhook( $raw, strtoupper( pv_sign( $raw ) ), time() )[0], 'header case does not matter' );
	}
);

pv_test(
	'no work is done before the signature check',
	function () {
		$gateway                     = pv_gateway();
		$GLOBALS['pv_order_lookups'] = 0;
		$result                      = $gateway->process_webhook( 'not json at all', 'sha256=bad', time() );
		pv_same( 401, $result[0], 'refused' );
		pv_same( 0, $GLOBALS['pv_order_lookups'], 'no order was looked up' );
	}
);

pv_test(
	'malformed JSON (400) and stale or missing timestamps (400)',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice();
		$raw     = '{"status":"paid",';
		pv_same( 400, $gateway->process_webhook( $raw, pv_sign( $raw ), time() )[0], 'malformed JSON' );
		pv_same( array( 400, 'Stale or missing timestamp' ), pv_wc_webhook( $gateway, array( 'timestamp' => pv_iso( time() - 16 * 60 ) ) ), 'older than 15 minutes' );
		pv_same( 400, pv_wc_webhook( $gateway, array( 'timestamp' => pv_iso( time() + 16 * 60 ) ) )[0], 'more than 15 minutes ahead' );
		pv_same( 400, pv_wc_webhook( $gateway, array( 'timestamp' => null ) )[0], 'missing' );
		pv_same( 400, pv_wc_webhook( $gateway, array( 'timestamp' => 'yesterday-ish' ) )[0], 'unreadable' );
		pv_same( 'pending', $order->status, 'order untouched' );
		pv_same( 200, pv_wc_webhook( $gateway, array( 'timestamp' => pv_iso( time() - 14 * 60 ) ) )[0], '14 minutes old is accepted' );
	}
);

pv_test(
	'invoice id mismatch (400) and unknown order (404) leave orders unchanged',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice();
		pv_same( array( 400, 'Invoice does not belong to this order' ), pv_wc_webhook( $gateway, array( 'invoice_id' => 'inv_ffffffffffffffffffff' ) ), 'other invoice' );
		pv_same( 404, pv_wc_webhook( $gateway, array( 'order_id' => '999' ) )[0], 'unknown order' );
		pv_same( 400, pv_wc_webhook( $gateway, array( 'invoice_id' => '' ) )[0], 'missing invoice id' );
		pv_same( 'pending', $order->status, 'still pending' );
		pv_same( 0, count( $order->notes ), 'no notes' );
	}
);

pv_test(
	'paid: the order is marked paid exactly once; the same webhook again is a no-op',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice();
		$tx      = '0x' . str_repeat( 'c3', 32 );
		pv_same( array( 200, 'Order marked paid' ), pv_wc_webhook( $gateway ), 'first delivery' );
		pv_same( 'processing', $order->status, 'paid' );
		pv_same( $tx, $order->transaction_id, 'transaction id is the tx hash' );
		pv_same( 1, $order->completions, 'payment_complete once' );
		pv_same( 1, $order->notes_containing( 'Payvify payment confirmed: 25.00 USDC on Base. Transaction: ' . $tx ), 'confirmation note' );
		pv_same( 'base', $order->meta['_payvify_network'], 'network stored' );
		pv_same( $tx, $order->meta['_payvify_tx_hash'], 'tx stored' );

		$notes = count( $order->notes );
		pv_same( array( 200, 'Payment already recorded' ), pv_wc_webhook( $gateway ), 'second delivery' );
		pv_same( 1, $order->completions, 'still once' );
		pv_same( $notes, count( $order->notes ), 'no new note' );
		pv_same( array(), $GLOBALS['wpdb']->rows, 'lock released' );
	}
);

pv_test(
	'amount mismatch: a note for review, 200, order unchanged, note added once',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice();
		$result  = pv_wc_webhook( $gateway, array( 'requested_amount' => 24.0, 'base_amount' => 24.0 ) );
		pv_same( array( 200, 'Amount mismatch recorded for manual review' ), $result, 'acknowledged' );
		pv_same( 'pending', $order->status, 'not paid' );
		pv_same( 0, $order->completions, 'payment_complete not called' );
		pv_same( 1, $order->notes_containing( 'needs manual review' ), 'review note' );
		pv_contains( 'was for 24.00 USD but the order total is 25.00 USD', $order->notes[0], 'amounts in the note' );
		pv_wc_webhook( $gateway, array( 'requested_amount' => 24.0, 'base_amount' => 24.0 ) );
		pv_same( 1, $order->notes_containing( 'needs manual review' ), 'not repeated' );
		pv_same( 200, pv_wc_webhook( $gateway, array( 'requested_amount' => 25.01 ) )[0], 'one cent is within tolerance' );
		pv_same( 'processing', $order->status, 'paid within tolerance' );
	}
);

pv_test(
	'amount check: requested_amount + amount_currency first, else base_amount in USD',
	function () {
		$invoice = Payvify_WC_Rules::normalize_invoice( array( 'base_amount' => 27.0, 'requested_amount' => 25.0, 'amount_currency' => 'EUR' ) );
		pv_assert( Payvify_WC_Rules::amount_check( $invoice, 25.0, 'EUR', 'EUR' )['ok'], 'EUR invoice matches EUR order' );
		pv_assert( ! Payvify_WC_Rules::amount_check( $invoice, 25.0, 'USD', 'USD' )['ok'], 'EUR payment does not match a USD order' );
		$legacy = Payvify_WC_Rules::normalize_invoice( array( 'base_amount' => 25.0 ) );
		pv_assert( Payvify_WC_Rules::amount_check( $legacy, 25.0, 'USD', 'USD' )['ok'], 'base_amount in USD for USD invoices' );
		pv_assert( ! Payvify_WC_Rules::amount_check( $legacy, 25.0, 'EUR', 'EUR' )['ok'], 'a USD amount never satisfies a EUR order' );
		pv_assert( ! Payvify_WC_Rules::amount_check( Payvify_WC_Rules::normalize_invoice( array() ), 25.0, 'USD', 'USD' )['ok'], 'no amount at all' );
		pv_assert( ! Payvify_WC_Rules::amount_check( $legacy, 25.02, 'USD', 'USD' )['ok'], 'two cents off' );
		$usd_both = Payvify_WC_Rules::normalize_invoice( array( 'base_amount' => 24.0, 'requested_amount' => 25.0, 'amount_currency' => 'USD' ) );
		$check    = Payvify_WC_Rules::amount_check( $usd_both, 25.0, 'USD', 'USD' );
		pv_assert( ! $check['ok'], 'a USD invoice whose base_amount disagrees is refused' );
		pv_same( '24.00 USD', $check['invoice'], 'the deviating figure is reported' );
		pv_assert( Payvify_WC_Rules::amount_check( $invoice, 25.0, 'EUR', 'EUR' )['ok'], 'EUR invoices ignore the USD base_amount' );
	}
);

pv_test(
	'EUR orders: the invoice is in EUR and a EUR webhook pays the order',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 101, array( 'currency' => 'EUR', 'total' => '40.00' ) );
		$result  = pv_wc_webhook( $gateway, array( 'amount_currency' => 'EUR', 'requested_amount' => 40.0, 'base_amount' => 43.2 ) );
		pv_same( 'Order marked paid', $result[1], 'paid' );
		pv_same( 'processing', $order->status, 'order paid' );
	}
);

pv_test(
	'expired: a note once, order still awaiting payment; pending adds nothing, confirming puts the order on hold',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice();
		pv_same( array( 200, 'Expiry recorded' ), pv_wc_webhook( $gateway, array( 'status' => 'expired', 'event' => 'invoice.expired' ) ), 'expired' );
		pv_wc_webhook( $gateway, array( 'status' => 'expired' ) );
		pv_same( 1, $order->notes_containing( 'Payvify invoice expired without payment' ), 'one note' );
		pv_same( 'pending', $order->status, 'still pending' );
		pv_same( 'expired', $order->meta['_payvify_invoice_status'], 'status stored' );

		$order2 = pv_wc_order_with_invoice( 102, array(), array( '_payvify_invoice_id' => 'inv_00000000000000000002' ) );
		pv_same( 200, pv_wc_webhook( $gateway, array( 'order_id' => '102', 'invoice_id' => 'inv_00000000000000000002', 'status' => 'confirming' ) )[0], 'confirming' );
		pv_same( 200, pv_wc_webhook( $gateway, array( 'order_id' => '102', 'invoice_id' => 'inv_00000000000000000002', 'status' => 'pending' ) )[0], 'pending' );
		pv_same( 1, $order2->notes_containing( 'is waiting for network confirmations' ), 'confirming: on hold, with one note' );
		pv_same( 1, count( $order2->notes ), 'no note for pending' );
		pv_same( 'on-hold', $order2->status, 'on hold' );
		pv_same( 'pending', $order2->meta['_payvify_invoice_status'], 'latest status stored' );
	}
);

pv_test(
	'cancelled or refunded orders and orders already paid by another payment only get a note',
	function () {
		$gateway   = pv_gateway();
		$cancelled = pv_wc_order_with_invoice( 101, array( 'status' => 'cancelled' ) );
		pv_same( 'Order is not awaiting payment; recorded for manual review', pv_wc_webhook( $gateway )[1], 'cancelled' );
		pv_same( 'cancelled', $cancelled->status, 'stays cancelled' );
		pv_same( 1, $cancelled->notes_containing( 'review it manually' ), 'review note' );

		$paid = pv_wc_order_with_invoice( 102, array( 'status' => 'processing', 'transaction_id' => '0xother' ), array( '_payvify_invoice_id' => 'inv_00000000000000000002' ) );
		pv_same( 'Order already paid', pv_wc_webhook( $gateway, array( 'order_id' => '102', 'invoice_id' => 'inv_00000000000000000002' ) )[1], 'already paid' );
		pv_same( 1, $paid->notes_containing( 'already paid' ), 'possible double payment noted' );
		pv_same( 0, $paid->completions, 'not completed again' );
	}
);

pv_test(
	'invoices from version 1.x still carry the order key check',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 101, array(), array( '_payvify_amount_currency' => '' ) );
		pv_same( array( 400, 'Order key mismatch' ), pv_wc_webhook( $gateway, array( 'metadata' => array( 'wc_order_key' => 'wc_order_other' ) ) ), 'wrong key' );
		pv_same( 'Order marked paid', pv_wc_webhook( $gateway, array( 'metadata' => array( 'wc_order_key' => 'wc_order_testkey' ), 'amount_currency' => null, 'requested_amount' => null ) )[1], 'right key, USD by default' );
		pv_same( 'processing', $order->status, 'paid' );
	}
);

/* ------------------------------------------------------------------------- */
/* Checkout                                                                   */
/* ------------------------------------------------------------------------- */

pv_test(
	'process_payment sends the order total in USD with the documented fields',
	function () {
		$gateway = pv_gateway();
		$order   = pv_order( 201, array( 'total' => '19.99' ) );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_aaaaaaaaaaaaaaaaaaaa', 'order_id' => '201', 'payment_url' => 'https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa', 'expires_at' => pv_iso( time() + 1800 ), 'status' => 'pending' ) );
		$result = $gateway->process_payment( 201 );
		pv_same( array( 'result' => 'success', 'redirect' => 'https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa' ), $result, 'redirect to the payment page' );
		$requests = pv_requests( 'POST', '/api/v1/invoices' );
		pv_same( 1, count( $requests ), 'one invoice request' );
		$req  = $requests[0];
		$body = json_decode( $req['args']['body'], true );
		pv_same( 'https://payvify.io/api/v1/invoices', $req['url'], 'URL' );
		pv_same( pv_key(), $req['args']['headers']['X-Payvify-Key'], 'key header' );
		pv_same( 'application/json', $req['args']['headers']['Content-Type'], 'content type' );
		pv_same( 'Payvify-WooCommerce/2.0.0', $req['args']['user-agent'], 'user agent' );
		pv_same( 20, $req['args']['timeout'], '20 s timeout' );
		pv_same( 0, $req['args']['redirection'], 'no redirects' );
		pv_same( 19.99, $body['amount'], 'amount' );
		pv_same( 'USD', $body['amount_currency'], 'currency' );
		pv_same( '201', $body['order_id'], 'order id as a string' );
		pv_same( 'Order #201 at Test Shop & Co', $body['description'], 'description' );
		pv_same( 'http://shop.test/?wc-api=wc_payvify_gateway', $body['callback_url'], 'old webhook endpoint name' );
		pv_same( $order->get_checkout_order_received_url(), $body['success_url'], 'success url' );
		pv_same( array( 'platform' => 'woocommerce', 'platform_version' => '11.3.1', 'plugin_version' => '2.0.0', 'order_ref' => '201', 'store_url' => 'http://shop.test/' ), $body['metadata'], 'metadata' );
		pv_assert( ! isset( $body['network'] ) && ! isset( $body['currency'] ), 'customer choice sends no network or currency' );
		pv_assert( ! isset( $body['metadata']['replaces_invoice'] ), 'a first invoice replaces nothing' );
		pv_same( 1, $order->notes_containing( 'Payvify invoice inv_aaaaaaaaaaaaaaaaaaaa created for 19.99 USD (customer chooses the coin)' ), 'created note' );
		pv_same( 'inv_aaaaaaaaaaaaaaaaaaaa', $order->meta['_payvify_invoice_id'], 'invoice id stored' );
		pv_same( 'https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa', $order->meta['_payvify_payment_url'], 'payment url stored' );
		pv_same( 'USD', $order->meta['_payvify_amount_currency'], 'amount currency stored' );
		pv_assert( '' !== $order->meta['_payvify_expires_at'], 'expiry stored' );
	}
);

pv_test(
	'one chosen pair is sent as network and currency; EUR stores send EUR',
	function () {
		$gateway = pv_gateway( array( 'coins' => 'tron:USDT' ) );
		pv_order( 202, array( 'currency' => 'EUR', 'total' => '12.50' ) );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_bbbbbbbbbbbbbbbbbbbb', 'order_id' => '202', 'payment_url' => 'https://payvify.io/pay/inv_bbbbbbbbbbbbbbbbbbbb', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'success', $gateway->process_payment( 202 )['result'], 'a 200 replay is accepted too' );
		$body = json_decode( pv_requests( 'POST' )[0]['args']['body'], true );
		pv_same( 'tron', $body['network'], 'network' );
		pv_same( 'USDT', $body['currency'], 'currency' );
		pv_same( 'EUR', $body['amount_currency'], 'EUR' );
		pv_same( 12.5, $body['amount'], 'amount' );
	}
);

pv_test(
	'currencies other than USD and EUR: hidden at checkout and refused at payment',
	function () {
		$GLOBALS['pv_store_currency'] = 'GBP';
		$gateway                      = pv_gateway();
		pv_assert( ! $gateway->is_available(), 'hidden for a GBP store' );
		$GLOBALS['pv_store_currency'] = 'EUR';
		pv_assert( $gateway->is_available(), 'shown for a EUR store' );
		$GLOBALS['pv_store_currency'] = 'USD';
		pv_assert( $gateway->is_available(), 'shown for a USD store' );
		pv_order( 203, array( 'currency' => 'GBP' ) );
		$result = $gateway->process_payment( 203 );
		pv_same( 'failure', $result['result'], 'refused' );
		pv_same( 0, count( pv_requests( 'POST' ) ), 'no invoice created' );
		pv_assert( ! pv_gateway( array( 'api_key' => '' ) )->is_available(), 'hidden without an API key' );
		pv_assert( ! pv_gateway( array( 'enabled' => 'no' ) )->is_available(), 'hidden when disabled' );
	}
);

pv_test(
	'a failed invoice request shows the short message and logs the status and error',
	function () {
		$gateway = pv_gateway();
		$order   = pv_order( 204 );
		pv_http_respond( 'POST /api/v1/invoices', 400, array( 'error' => 'This amount is below the $0.50 minimum.' ) );
		$result = $gateway->process_payment( 204 );
		pv_same( 'failure', $result['result'], 'failure' );
		pv_same( 'We could not start the crypto payment. Please try again or choose another payment method.', $result['message'], 'customer message' );
		pv_same( array( 'error', 'We could not start the crypto payment. Please try again or choose another payment method.' ), $GLOBALS['pv_notices'][0], 'notice' );
		pv_contains( 'HTTP 400 - This amount is below the $0.50 minimum.', $order->notes[0], 'admin note has status and error' );
		pv_same( 'error', $GLOBALS['pv_logs'][0][0], 'logged as an error' );
		pv_same( 'payvify', $GLOBALS['pv_logs'][0][2], 'log source' );
		foreach ( $GLOBALS['pv_logs'] as $log ) {
			pv_assert( false === strpos( $log[1], pv_key() ) && false === strpos( $log[1], pv_secret() ), 'no secrets in logs' );
		}
		pv_same( '', $order->get_meta( '_payvify_invoice_id' ), 'nothing stored' );
	}
);

pv_test(
	'an open invoice is reused instead of creating a second one',
	function () {
		$gateway = pv_gateway();
		pv_wc_order_with_invoice( 205, array( 'total' => '25.00' ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '205', 'status' => 'pending' ) );
		$result = $gateway->process_payment( 205 );
		pv_same( 'https://payvify.io/pay/inv_00000000000000000001', $result['redirect'], 'same payment page' );
		pv_same( 0, count( pv_requests( 'POST' ) ), 'no new invoice' );
	}
);

pv_test(
	'an expired invoice is replaced, and a late payment of the old one is still recognised',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 206 );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '206', 'status' => 'expired' ) );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_cccccccccccccccccccc', 'order_id' => '206', 'payment_url' => 'https://payvify.io/pay/inv_cccccccccccccccccccc', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'https://payvify.io/pay/inv_cccccccccccccccccccc', $gateway->process_payment( 206 )['redirect'], 'new invoice' );
		pv_same( 'inv_cccccccccccccccccccc', $order->meta['_payvify_invoice_id'], 'new id stored' );
		pv_same( 'inv_00000000000000000001', $order->meta['_payvify_previous_invoices'][0]['id'], 'old id remembered' );
		$body = json_decode( pv_requests( 'POST' )[0]['args']['body'], true );
		pv_same( 'inv_00000000000000000001', $body['metadata']['replaces_invoice'], 'the new request names the invoice it replaces' );
		pv_same( 1, $order->notes_containing( 'Payvify invoice inv_cccccccccccccccccccc created for 25.00 USD' ), 'created note' );
		pv_same( 'Order marked paid', pv_wc_webhook( $gateway, array( 'order_id' => '206' ) )[1], 'late payment of the old invoice' );
		pv_same( 'processing', $order->status, 'paid' );
	}
);

pv_test(
	'a changed total creates a new invoice; Payvify unreachable falls back to the stored expiry',
	function () {
		$gateway = pv_gateway();
		pv_wc_order_with_invoice( 207, array( 'total' => '30.00' ), array( '_payvify_amount' => '25.00' ) );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_dddddddddddddddddddd', 'order_id' => '207', 'payment_url' => 'https://payvify.io/pay/inv_dddddddddddddddddddd', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'https://payvify.io/pay/inv_dddddddddddddddddddd', $gateway->process_payment( 207 )['redirect'], 'new invoice for the new total' );

		pv_wc_order_with_invoice( 208 );
		pv_http_respond( 'GET /api/v1/invoices/', new WP_Error( 'x', 'cURL error 28' ), null );
		pv_same( 'https://payvify.io/pay/inv_00000000000000000001', $gateway->process_payment( 208 )['redirect'], 'reused while Payvify is unreachable' );
	}
);

pv_test(
	'a stored invoice that is now paid completes the order and goes to the thank-you page',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 209 );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '209', 'status' => 'paid', 'base_amount' => 25.0, 'amount_currency' => 'USD', 'requested_amount' => 25.0, 'tx_hash' => '0x' . str_repeat( 'e5', 32 ), 'network' => 'solana', 'currency' => 'USDC', 'pay_amount' => '25.00' ) );
		$result = $gateway->process_payment( 209 );
		pv_same( $order->get_checkout_order_received_url(), $result['redirect'], 'thank-you page' );
		pv_same( 'processing', $order->status, 'paid' );
	}
);

pv_test(
	'200 and 201 are both accepted: an invoice handed back with 200 that was not stored yet is bound with an "already open" note, never "created"',
	function () {
		$gateway = pv_gateway();
		$order   = pv_order( 211 );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_a1a1a1a1a1a1a1a1a1a1', 'order_id' => '211', 'status' => 'pending', 'payment_url' => 'https://payvify.io/pay/inv_a1a1a1a1a1a1a1a1a1a1', 'expires_at' => pv_iso( time() + 1500 ) ) );
		$result = $gateway->process_payment( 211 );
		pv_same( 'https://payvify.io/pay/inv_a1a1a1a1a1a1a1a1a1a1', $result['redirect'], 'sent to the open invoice' );
		pv_same( 'inv_a1a1a1a1a1a1a1a1a1a1', $order->meta['_payvify_invoice_id'], 'bound to the order' );
		pv_same( 0, $order->notes_containing( 'created' ), 'no "created" note for an invoice that was not created now' );
		pv_same( 1, $order->notes_containing( 'Payvify invoice inv_a1a1a1a1a1a1a1a1a1a1 for 25.00 USD (customer chooses the coin) was already open for this order and is used again.' ), 'already-open note' );
		pv_assert( ! isset( $order->meta['_payvify_invoice_created_at'] ), 'creation time not set' );
	}
);

pv_test(
	'a 200 that hands back the stored invoice changes nothing and adds no note (a request about to replace it, against an API that ignores the replacement)',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 212, array(), array( '_payvify_expires_at' => pv_iso( time() + 60 ) ) );
		$before  = $order->meta;
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '212', 'status' => 'pending' ) );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '212', 'status' => 'pending', 'payment_url' => 'https://payvify.io/pay/inv_00000000000000000001', 'expires_at' => pv_iso( time() + 60 ) ) );
		$result = $gateway->process_payment( 212 );
		pv_same( 'https://payvify.io/pay/inv_00000000000000000001', $result['redirect'], 'sent to the stored invoice' );
		$body = json_decode( pv_requests( 'POST' )[0]['args']['body'], true );
		pv_same( 'inv_00000000000000000001', $body['metadata']['replaces_invoice'], 'the request asked for a replacement' );
		pv_same( $before, $order->meta, 'stored invoice data unchanged' );
		pv_same( 0, count( $order->notes ), 'no note' );
	}
);

pv_test(
	'an invoice with less than two minutes left by Payvify\'s clock is replaced, so the customer gets a full payment window',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 213 );
		// Stored expiry 30 minutes away, but Payvify reports 90 seconds left.
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '213', 'status' => 'pending', 'expires_at' => pv_iso( time() + 90 ) ) );
		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_b2b2b2b2b2b2b2b2b2b2', 'order_id' => '213', 'status' => 'pending', 'payment_url' => 'https://payvify.io/pay/inv_b2b2b2b2b2b2b2b2b2b2', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'https://payvify.io/pay/inv_b2b2b2b2b2b2b2b2b2b2', $gateway->process_payment( 213 )['redirect'], 'new invoice' );
		$body = json_decode( pv_requests( 'POST' )[0]['args']['body'], true );
		pv_same( 'inv_00000000000000000001', $body['metadata']['replaces_invoice'], 'names the invoice it replaces' );
		pv_same( 'inv_00000000000000000001', $order->meta['_payvify_previous_invoices'][0]['id'], 'the old one still recognised' );

		// More than two minutes left: reused.
		$order2 = pv_wc_order_with_invoice( 214 );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '214', 'status' => 'pending', 'expires_at' => pv_iso( time() + 600 ) ) );
		$GLOBALS['pv_http_log'] = array();
		pv_same( 'https://payvify.io/pay/inv_00000000000000000001', $gateway->process_payment( 214 )['redirect'], 'reused' );
		pv_same( 0, count( pv_requests( 'POST' ) ), 'no new invoice' );
	}
);

pv_test(
	'an answer for another order or another shop is never bound to the order',
	function () {
		$gateway = pv_gateway();
		$order   = pv_order( 215 );
		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_c3c3c3c3c3c3c3c3c3c3', 'order_id' => '999', 'payment_url' => 'https://payvify.io/pay/inv_c3c3c3c3c3c3c3c3c3c3', 'expires_at' => pv_iso( time() + 1800 ) ) );
		$result = $gateway->process_payment( 215 );
		pv_same( 'failure', $result['result'], 'refused' );
		pv_same( '', $order->get_meta( '_payvify_invoice_id' ), 'nothing stored' );
		pv_contains( 'it is the invoice of order 999, not 215', $order->notes[0], 'reason noted' );
		pv_contains( 'Each shop must use its own Payvify store and API key', $order->notes[0], 'what to do' );

		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_c3c3c3c3c3c3c3c3c3c3', 'order_id' => '215', 'metadata' => array( 'platform' => 'woocommerce', 'order_ref' => '215', 'store_url' => 'https://other-shop.example/' ), 'payment_url' => 'https://payvify.io/pay/inv_c3c3c3c3c3c3c3c3c3c3', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'failure', $gateway->process_payment( 215 )['result'], 'another shop on the same key is refused' );
		pv_same( '', $order->get_meta( '_payvify_invoice_id' ), 'still nothing stored' );
		pv_contains( 'its store_url is https://other-shop.example/', end( $order->notes ), 'store named' );

		pv_http_respond( 'POST /api/v1/invoices', 201, array( 'invoice_id' => 'inv_c3c3c3c3c3c3c3c3c3c3', 'payment_url' => 'https://payvify.io/pay/inv_c3c3c3c3c3c3c3c3c3c3', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'failure', $gateway->process_payment( 215 )['result'], 'an answer without order_id is refused' );

		pv_http_respond( 'POST /api/v1/invoices', 200, array( 'invoice_id' => 'inv_c3c3c3c3c3c3c3c3c3c3', 'order_id' => '215', 'metadata' => array( 'platform' => 'woocommerce', 'order_ref' => '215', 'store_url' => 'http://shop.test/' ), 'payment_url' => 'https://payvify.io/pay/inv_c3c3c3c3c3c3c3c3c3c3', 'expires_at' => pv_iso( time() + 1800 ) ) );
		pv_same( 'success', $gateway->process_payment( 215 )['result'], 'the same shop and order is accepted' );
		pv_same( '', Payvify_WC_Rules::created_invoice_mismatch( array( 'order_id' => '7' ), array( 'order_id' => '7', 'metadata' => array( 'store_url' => 'x' ) ) ), 'no metadata in the answer: order id is enough' );
	}
);

/* ------------------------------------------------------------------------- */
/* Unpaid-order cleanup (hold stock) and late payments                        */
/* ------------------------------------------------------------------------- */

pv_test(
	'the unpaid-order cleanup keeps orders whose invoice is open or confirming, and leaves other orders alone',
	function () {
		pv_gateway();
		$open       = pv_wc_order_with_invoice( 501 );
		$confirming = pv_wc_order_with_invoice( 502, array(), array( '_payvify_invoice_status' => 'confirming', '_payvify_expires_at' => pv_iso( time() - 3600 ) ) );
		$review     = pv_wc_order_with_invoice( 503, array(), array( '_payvify_invoice_status' => 'expired', '_payvify_expires_at' => pv_iso( time() - 60 ), '_payvify_notes_done' => array( 'amount:inv_00000000000000000001:0xab' ) ) );
		$other      = pv_order( 504, array( 'payment_method' => 'bacs' ) );
		$no_invoice = pv_order( 505 );
		pv_same( false, apply_filters( 'woocommerce_cancel_unpaid_order', true, $open ), 'open invoice: kept' );
		pv_same( false, apply_filters( 'woocommerce_cancel_unpaid_order', true, $confirming ), 'confirming: kept' );
		pv_same( false, apply_filters( 'woocommerce_cancel_unpaid_order', true, $review ), 'payment waiting for review: kept' );
		pv_same( true, apply_filters( 'woocommerce_cancel_unpaid_order', true, $other ), 'other gateways untouched' );
		pv_same( true, apply_filters( 'woocommerce_cancel_unpaid_order', true, $no_invoice ), 'no invoice: cancelled as usual' );
		pv_same( false, apply_filters( 'woocommerce_cancel_unpaid_order', false, $open ), 'never turns a keep into a cancel' );
		pv_same( 0, count( pv_requests( 'GET' ) ), 'no request needed for those' );
		pv_assert( ! isset( $open->meta['_payvify_auto_cancelled'] ), 'not marked' );
	}
);

pv_test(
	'an expired invoice: Payvify is asked once more; a payment found keeps the order, otherwise it is cancelled and marked',
	function () {
		pv_gateway();
		$expired = pv_wc_order_with_invoice( 511, array(), array( '_payvify_expires_at' => pv_iso( time() - 600 ) ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '511', 'status' => 'expired' ) );
		pv_same( true, apply_filters( 'woocommerce_cancel_unpaid_order', true, $expired ), 'cancelled' );
		pv_assert( $expired->meta['_payvify_auto_cancelled'] > 0, 'marked as cancelled by the cleanup' );

		$paid = pv_wc_order_with_invoice( 512, array(), array( '_payvify_expires_at' => pv_iso( time() - 600 ) ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '512', 'status' => 'paid', 'base_amount' => 25.0, 'tx_hash' => '0x' . str_repeat( 'd4', 32 ), 'network' => 'bitcoin', 'currency' => 'BTC', 'pay_amount' => '0.00026316' ) );
		pv_same( false, apply_filters( 'woocommerce_cancel_unpaid_order', true, $paid ), 'a payment found at the last moment keeps the order' );
		pv_same( 'processing', $paid->status, 'and marks it paid' );

		$late = pv_wc_order_with_invoice( 513, array(), array( '_payvify_expires_at' => pv_iso( time() - 600 ) ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '513', 'status' => 'confirming' ) );
		pv_same( false, apply_filters( 'woocommerce_cancel_unpaid_order', true, $late ), 'a payment confirming at the last moment keeps the order' );
		pv_same( 'on-hold', $late->status, 'on hold while it confirms' );
	}
);

pv_test(
	'at most five last-moment checks per cleanup run; the rest are cancelled without one',
	function () {
		pv_gateway();
		$cancelled = 0;
		for ( $i = 0; $i < 7; $i++ ) {
			$order = pv_wc_order_with_invoice( 520 + $i, array(), array( '_payvify_invoice_id' => 'inv_000000000000000005' . ( 20 + $i ), '_payvify_expires_at' => pv_iso( time() - 600 ) ) );
			pv_http_respond( 'GET /api/v1/invoices/inv_000000000000000005' . ( 20 + $i ), 200, array( 'invoice_id' => 'inv_000000000000000005' . ( 20 + $i ), 'order_id' => (string) ( 520 + $i ), 'status' => 'expired' ) );
			$cancelled += apply_filters( 'woocommerce_cancel_unpaid_order', true, $order ) ? 1 : 0;
		}
		pv_same( 7, $cancelled, 'all cancelled' );
		pv_same( 5, count( pv_requests( 'GET' ) ), 'five checks' );
	}
);

pv_test(
	'a payment confirming puts the order on hold; if that invoice then expires, the order is pending again',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 530, array(), array( '_payvify_invoice_id' => 'inv_00000000000000000530' ) );
		pv_same( 200, pv_wc_webhook( $gateway, array( 'order_id' => '530', 'invoice_id' => 'inv_00000000000000000530', 'status' => 'confirming' ) )[0], 'confirming accepted' );
		pv_same( 'on-hold', $order->status, 'on hold' );
		pv_same( 1, $order->notes_containing( 'is waiting for network confirmations' ), 'note' );
		pv_same( 'confirming', $order->meta['_payvify_invoice_status'], 'status stored' );
		pv_wc_webhook( $gateway, array( 'order_id' => '530', 'invoice_id' => 'inv_00000000000000000530', 'status' => 'confirming' ) );
		pv_same( array( 'pending>on-hold' ), $order->status_history, 'moved once' );
		pv_same( 'Order marked paid', pv_wc_webhook( $gateway, array( 'order_id' => '530', 'invoice_id' => 'inv_00000000000000000530' ) )[1], 'paid from on hold' );
		pv_same( 'processing', $order->status, 'paid' );

		$dropped = pv_wc_order_with_invoice( 531, array(), array( '_payvify_invoice_id' => 'inv_00000000000000000531' ) );
		pv_wc_webhook( $gateway, array( 'order_id' => '531', 'invoice_id' => 'inv_00000000000000000531', 'status' => 'confirming' ) );
		pv_wc_webhook( $gateway, array( 'order_id' => '531', 'invoice_id' => 'inv_00000000000000000531', 'status' => 'expired' ) );
		pv_same( 'pending', $dropped->status, 'pending again: the customer can pay again' );
		pv_same( 1, $dropped->notes_containing( 'did not complete' ), 'note' );

		$held = pv_wc_order_with_invoice( 532, array( 'status' => 'on-hold' ), array( '_payvify_invoice_id' => 'inv_00000000000000000532' ) );
		pv_wc_webhook( $gateway, array( 'order_id' => '532', 'invoice_id' => 'inv_00000000000000000532', 'status' => 'expired' ) );
		pv_same( 'on-hold', $held->status, 'an order put on hold by someone else stays on hold' );
	}
);

pv_test(
	'a payment that arrives after WooCommerce cancelled the order as unpaid completes it again; a cancellation by a person is only noted',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 540, array( 'status' => 'cancelled' ), array( '_payvify_auto_cancelled' => time() - 60 ) );
		$tx      = '0x' . str_repeat( 'c3', 32 );
		pv_same( array( 200, 'Order marked paid after an automatic cancellation' ), pv_wc_webhook( $gateway, array( 'order_id' => '540' ) ), 'paid' );
		pv_same( 'processing', $order->status, 'processing' );
		pv_same( array( 'cancelled>pending' ), $order->status_history, 'back to pending, then completed' );
		pv_same( 1, $order->completions, 'payment_complete once' );
		pv_same( $tx, $order->transaction_id, 'transaction id' );
		pv_same( 1, $order->notes_containing( 'cancelled automatically by WooCommerce' ), 'stock note for the merchant' );
		pv_assert( ! isset( $order->meta['_payvify_auto_cancelled'] ), 'mark cleared' );
		pv_same( array( 200, 'Payment already recorded' ), pv_wc_webhook( $gateway, array( 'order_id' => '540' ) ), 'second delivery is a no-op' );

		$by_hand = pv_wc_order_with_invoice( 541, array( 'status' => 'cancelled' ) );
		pv_same( 'Order is not awaiting payment; recorded for manual review', pv_wc_webhook( $gateway, array( 'order_id' => '541' ) )[1], 'cancelled by a person' );
		pv_same( 'cancelled', $by_hand->status, 'stays cancelled' );
	}
);

pv_test(
	'polling also checks orders WooCommerce cancelled automatically, within the late-payment window',
	function () {
		pv_gateway();
		$auto  = pv_wc_order_with_invoice( 550, array( 'status' => 'cancelled' ), array( '_payvify_auto_cancelled' => time() - 60, '_payvify_expires_at' => pv_iso( time() - 3600 ) ) );
		$hand  = pv_wc_order_with_invoice( 551, array( 'status' => 'cancelled' ), array( '_payvify_invoice_id' => 'inv_00000000000000000551' ) );
		$stale = pv_wc_order_with_invoice( 552, array( 'status' => 'cancelled' ), array( '_payvify_invoice_id' => 'inv_00000000000000000552', '_payvify_auto_cancelled' => time() - 60, '_payvify_expires_at' => pv_iso( time() - 27 * HOUR_IN_SECONDS ) ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '550', 'status' => 'paid', 'base_amount' => 25.0, 'amount_currency' => 'USD', 'requested_amount' => 25.0, 'tx_hash' => '0x' . str_repeat( 'e6', 32 ), 'network' => 'base', 'currency' => 'USDC', 'pay_amount' => '25.00' ) );
		Payvify_WC_Plugin::run_poll();
		pv_same( 'processing', $auto->status, 'late payment found by the poll' );
		pv_same( 1, count( pv_requests( 'GET' ) ), 'cancelled by a person, or past the window: not checked' );
		pv_same( 'cancelled', $hand->status, 'unchanged' );
		pv_same( 'cancelled', $stale->status, 'unchanged' );
	}
);

/* ------------------------------------------------------------------------- */
/* Return page and polling                                                    */
/* ------------------------------------------------------------------------- */

pv_test(
	'polling: paid invoices complete their orders; at most 20 orders; only from a trusted URL',
	function () {
		$gateway = pv_gateway();
		$paid    = pv_wc_order_with_invoice( 301 );
		$open    = pv_wc_order_with_invoice( 302, array(), array( '_payvify_invoice_id' => 'inv_00000000000000000302' ) );
		pv_order( 303 ); // no invoice: skipped.
		$old = pv_wc_order_with_invoice( 304, array( 'date_created' => time() - 3 * DAY_IN_SECONDS ), array( '_payvify_invoice_id' => 'inv_00000000000000000304' ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '301', 'status' => 'paid', 'base_amount' => 25.0, 'tx_hash' => '0x' . str_repeat( 'a7', 32 ), 'network' => 'base', 'currency' => 'USDC', 'pay_amount' => '25.00' ) );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000302', 200, array( 'invoice_id' => 'inv_00000000000000000302', 'order_id' => '302', 'status' => 'pending' ) );
		Payvify_WC_Plugin::run_poll();
		pv_same( 'processing', $paid->status, 'paid order completed' );
		pv_same( 'pending', $open->status, 'open order unchanged' );
		pv_same( 2, count( pv_requests( 'GET' ) ), 'two checks (no invoice and too old are skipped)' );
		pv_assert( $open->meta['_payvify_last_polled_at'] > 0, 'last poll time stored' );
		pv_same( 'pending', $old->status, 'older than 48 hours is not checked' );
		pv_same( false, get_transient( 'payvify_wc_poll_running' ), 'run lock released' );

		for ( $i = 0; $i < 25; $i++ ) {
			pv_wc_order_with_invoice( 400 + $i, array(), array( '_payvify_invoice_id' => 'inv_0000000000000000' . ( 4000 + $i ) ) );
		}
		$GLOBALS['pv_http_log'] = array();
		Payvify_WC_Plugin::run_poll();
		pv_same( 20, count( pv_requests( 'GET' ) ), 'at most 20 orders per run' );

		pv_gateway( array( 'api_base_url' => 'http://evil.example' ) );
		$GLOBALS['pv_http_log'] = array();
		Payvify_WC_Plugin::run_poll();
		pv_same( 0, count( pv_requests( 'GET' ) ), 'an untrusted URL is never asked' );
	}
);

pv_test(
	'a status check ignores answers for another order',
	function () {
		$gateway = pv_gateway();
		$order   = pv_wc_order_with_invoice( 310 );
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '999', 'status' => 'paid', 'base_amount' => 25.0, 'tx_hash' => '0x' . str_repeat( 'a8', 32 ) ) );
		$gateway->check_order( $order, 'poll' );
		pv_same( 'pending', $order->status, 'not paid' );
	}
);

pv_test(
	'return page check needs the order key and is throttled',
	function () {
		pv_gateway();
		$order                           = pv_wc_order_with_invoice( 320 );
		$GLOBALS['pv_is_order_received'] = true;
		$GLOBALS['wp']                   = (object) array( 'query_vars' => array( 'order-received' => '320' ) );
		$_GET['key']   = 'wrong';
		Payvify_WC_Plugin::check_on_return();
		pv_same( 0, count( pv_requests( 'GET' ) ), 'wrong key: no check' );
		$_GET['key'] = 'wc_order_testkey';
		pv_http_respond( 'GET /api/v1/invoices/inv_00000000000000000001', 200, array( 'invoice_id' => 'inv_00000000000000000001', 'order_id' => '320', 'status' => 'paid', 'base_amount' => 25.0, 'tx_hash' => '0x' . str_repeat( 'a9', 32 ), 'network' => 'base', 'currency' => 'USDC', 'pay_amount' => '25.00' ) );
		Payvify_WC_Plugin::check_on_return();
		pv_same( 'processing', $order->status, 'paid on return' );
		$order->status = 'pending';
		Payvify_WC_Plugin::check_on_return();
		pv_same( 1, count( pv_requests( 'GET' ) ), 'second visit within 15 s is not checked again' );
	}
);

/* ------------------------------------------------------------------------- */
/* WordPress and WooCommerce wiring                                           */
/* ------------------------------------------------------------------------- */

pv_test(
	'HPOS and Cart and Checkout blocks compatibility are declared',
	function () {
		do_action( 'before_woocommerce_init' );
		$features = array_map(
			function ( $d ) {
				return $d[0];
			},
			\Automattic\WooCommerce\Utilities\FeaturesUtil::$declared
		);
		pv_same( array( 'custom_order_tables', 'cart_checkout_blocks' ), $features, 'both features' );
		pv_same( 'payvify-woocommerce.php', \Automattic\WooCommerce\Utilities\FeaturesUtil::$declared[0][1], 'declared for the plugin file' );
	}
);

pv_test(
	'the blocks integration registers payvify_crypto with an inline script handle',
	function () {
		pv_gateway();
		$registry = new class() {
			public $registered = array();
			public function register( $method ) {
				$this->registered[ $method->get_name() ] = $method;
			}
		};
		do_action( 'woocommerce_blocks_payment_method_type_registration', $registry );
		pv_assert( isset( $registry->registered['payvify_crypto'] ), 'registered' );
		$method = $registry->registered['payvify_crypto'];
		pv_assert( $method instanceof \Automattic\WooCommerce\Blocks\Payments\Integrations\AbstractPaymentMethodType, 'extends AbstractPaymentMethodType' );
		$method->initialize();
		pv_assert( $method->is_active(), 'active when configured' );
		pv_same( array( 'payvify-blocks' ), $method->get_payment_method_script_handles(), 'handle' );
		$script = $GLOBALS['pv_scripts']['payvify-blocks'];
		pv_same( '', $script['src'], 'no file: one PHP file plugin' );
		pv_same( array( 'wc-blocks-registry', 'wc-settings', 'wp-element', 'wp-html-entities' ), $script['deps'], 'dependencies' );
		pv_same( true, $script['in_footer'], 'footer' );
		pv_contains( 'wcBlocksRegistry.registerPaymentMethod', $script['inline'], 'registers the method' );
		pv_contains( 'canMakePayment', $script['inline'], 'canMakePayment' );
		$data = $method->get_payment_method_data();
		pv_same( 'Pay with crypto', $data['title'], 'title' );
		pv_same( array( 'USD', 'EUR' ), $data['currencies'], 'currencies' );
		$GLOBALS['pv_store_currency'] = 'JPY';
		pv_assert( ! $method->is_active(), 'inactive for a JPY store' );
	}
);

pv_test(
	'cron: scheduled on activation, cleared on deactivation, re-created when missing',
	function () {
		foreach ( $GLOBALS['pv_activation'] as $cb ) {
			call_user_func( $cb );
		}
		pv_same( 'payvify_wc_ten_minutes', $GLOBALS['pv_cron']['payvify_wc_poll_invoices']['recurrence'], 'scheduled every 10 minutes' );
		pv_same( 600, wp_get_schedules()['payvify_wc_ten_minutes']['interval'], '600 seconds' );
		foreach ( $GLOBALS['pv_deactivation'] as $cb ) {
			call_user_func( $cb );
		}
		pv_same( false, wp_next_scheduled( 'payvify_wc_poll_invoices' ), 'cleared' );
		Payvify_WC_Plugin::on_init();
		pv_assert( false !== wp_next_scheduled( 'payvify_wc_poll_invoices' ), 'self-healed' );
	}
);

pv_test(
	'upgrade from 1.x replaces the old default texts only',
	function () {
		update_option( 'woocommerce_payvify_crypto_settings', array( 'title' => 'Crypto & Stablecoins (USDC, USDT, SOL, BTC)', 'description' => 'My own words', 'api_key' => pv_key() ) );
		Payvify_WC_Plugin::on_init();
		$saved = get_option( 'woocommerce_payvify_crypto_settings' );
		pv_same( 'Pay with crypto', $saved['title'], 'old default title replaced' );
		pv_same( 'My own words', $saved['description'], 'custom description kept' );
		pv_same( pv_key(), $saved['api_key'], 'key kept' );
		pv_same( 'any', $saved['coins'], 'customer choice by default' );
		pv_same( '2.0.0', get_option( 'payvify_wc_version' ), 'version stored' );
	}
);

pv_test(
	'Test connection: nonce, capability and the four answers',
	function () {
		pv_gateway();
		$_POST = array( 'nonce' => 'bad' );
		try {
			Payvify_WC_Plugin::ajax_test_connection();
			pv_assert( false, 'must answer' );
		} catch ( PV_Json_Response $r ) {
			pv_same( 403, $r->status, 'bad nonce refused' );
		}
		$_POST              = array( 'nonce' => 'nonce-payvify_wc_test_connection' );
		$GLOBALS['pv_caps'] = false;
		try {
			Payvify_WC_Plugin::ajax_test_connection();
		} catch ( PV_Json_Response $r ) {
			pv_same( 403, $r->status, 'capability required' );
		}
		$GLOBALS['pv_caps'] = true;
		foreach ( array( 400 => array( true, 'Connected' ), 401 => array( false, 'refused the API key' ), 403 => array( false, 'suspended' ), 500 => array( false, 'could not be reached' ) ) as $status => $expect ) {
			delete_transient( 'payvify_wc_test_1' );
			pv_http_respond( 'POST /api/v1/invoices', $status, array( 'error' => 'x' ) );
			try {
				Payvify_WC_Plugin::ajax_test_connection();
			} catch ( PV_Json_Response $r ) {
				pv_same( $expect[0], $r->success, 'success flag for ' . $status );
				pv_contains( $expect[1], $r->data['message'], 'message for ' . $status );
			}
		}
		$last = pv_requests( 'POST' );
		pv_same( '{}', end( $last )['args']['body'], 'posts an empty object' );
	}
);

pv_test(
	'logs never contain keys or secrets',
	function () {
		pv_same( 'key pvf_live_[redacted] and whsec_[redacted]', Payvify_WC_Rules::redact( 'key ' . pv_key() . ' and ' . pv_secret() ), 'redacted' );
	}
);

pv_run( 'Payvify for WooCommerce unit tests' );
