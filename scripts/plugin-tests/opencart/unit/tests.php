<?php
// Test cases for run.php. Each test gets a fresh database, settings and fake Payvify API.
use Opencart\System\Library\Extension\Payvify\Gateway;
use PayvifyTest\Redirect;

// ======================================================================
// Library: pure rules
// ======================================================================

test('signature: accepts the exact HMAC and rejects everything else', function (): void {
	$body = '{"status":"paid","timestamp":"2026-11-30T10:00:00.000Z"}';
	$good = 'sha256=' . hash_hmac('sha256', $body, SECRET);

	ok(Gateway::verifySignature($body, $good, SECRET), 'valid signature');
	ok(Gateway::verifySignature($body, ' ' . $good . ' ', SECRET), 'surrounding spaces are ignored');
	ok(!Gateway::verifySignature($body . ' ', $good, SECRET), 'a changed body is rejected');
	ok(!Gateway::verifySignature($body, 'sha256=' . hash_hmac('sha256', $body, 'whsec_' . str_repeat('1', 48)), SECRET), 'another secret is rejected');
	ok(!Gateway::verifySignature($body, hash_hmac('sha256', $body, SECRET), SECRET), 'a signature without the sha256= prefix is rejected');
	ok(!Gateway::verifySignature($body, strtoupper($good), SECRET), 'upper-case hex is not the same string');
	ok(!Gateway::verifySignature($body, '', SECRET), 'a missing header is rejected');
	ok(!Gateway::verifySignature($body, $good, ''), 'no secret, no acceptance');
	ok(!Gateway::verifySignature($body, 'sha256=' . str_repeat('0', 64), SECRET), 'zero signature is rejected');
});

test('timestamp: 15 minutes either way, ISO 8601 only', function (): void {
	$now = 1796032800; // 2026-11-30T10:00:00Z

	ok(Gateway::isFreshTimestamp('2026-11-30T10:00:00.000Z', $now), 'now');
	ok(Gateway::isFreshTimestamp('2026-11-30T09:45:30.000Z', $now), '14.5 minutes old');
	ok(Gateway::isFreshTimestamp('2026-11-30T10:14:59Z', $now), '15 minutes ahead');
	ok(!Gateway::isFreshTimestamp('2026-11-30T09:44:59.000Z', $now), 'over 15 minutes old');
	ok(!Gateway::isFreshTimestamp('2026-11-30T10:15:01.000Z', $now), 'over 15 minutes ahead');
	ok(Gateway::isFreshTimestamp('2026-11-30T11:00:00+01:00', $now), 'offsets are applied');
	ok(!Gateway::isFreshTimestamp(null, $now), 'missing');
	ok(!Gateway::isFreshTimestamp('', $now), 'empty');
	ok(!Gateway::isFreshTimestamp(1796032800, $now), 'a number is not accepted');
	ok(!Gateway::isFreshTimestamp('yesterday', $now), 'free text is not accepted');
	ok(!Gateway::isFreshTimestamp('2026-11-30 10:00:00', $now), 'no time zone, not accepted');
	ok(!Gateway::isFreshTimestamp(['2026-11-30T10:00:00Z'], $now), 'arrays are not accepted');
});

test('coins: 22 pairs, customer choice, nothing else', function (): void {
	eq(22, count(Gateway::RAILS), '22 pairs');
	ok(Gateway::isValidRail(''), 'customer choice');
	eq([], Gateway::railParts(''), 'customer choice sends no network or currency');
	eq(['network' => 'tron', 'currency' => 'USDT'], Gateway::railParts('tron:USDT'), 'TRON USDT');
	eq(['network' => 'solana', 'currency' => 'EURC'], Gateway::railParts('solana:EURC'), 'Solana EURC');
	ok(!Gateway::isValidRail('base_sepolia:USDC'), 'unknown network');
	ok(!Gateway::isValidRail('base:BTC'), 'unknown pair');
	ok(!Gateway::isValidRail('base:usdc'), 'case matters');
	eq([], Gateway::railParts('ethereum:ETH'), 'unknown pair sends nothing');

	foreach (Gateway::RAILS as $rail => $label) {
		$parts = Gateway::railParts($rail);
		eq($rail, $parts['network'] . ':' . $parts['currency'], 'split of ' . $rail);
		ok(isset(Gateway::NETWORK_NAMES[$parts['network']]), 'network name for ' . $rail);
		ok($label !== '', 'label for ' . $rail);
	}
});

test('amounts: USD and EUR as they are, other currencies converted with the stored rate', function (): void {
	$usd = Gateway::invoiceAmount(12.3449, 'USD', 1.0, 2, 1.0);
	eq(['amount' => 12.34, 'amount_currency' => 'USD', 'order_amount' => 12.34, 'order_currency' => 'USD', 'rate' => 1.0], $usd, 'USD order');

	$eur = Gateway::invoiceAmount(100.0, 'EUR', 0.92, 2, 1.0);
	eq(92.0, $eur['amount'], 'EUR amount uses the order currency value');
	eq('EUR', $eur['amount_currency'], 'EUR is sent as EUR');

	// Default currency USD, order in GBP at 0.79: 100 USD of goods = 79.00 GBP = 100.00 USD.
	$gbp = Gateway::invoiceAmount(100.0, 'GBP', 0.79, 2, 1.0);
	eq('USD', $gbp['amount_currency'], 'GBP is sent as USD');
	eq(79.0, $gbp['order_amount'], 'GBP order amount');
	eq(100.0, $gbp['amount'], 'converted amount');
	ok(abs($gbp['rate'] - 1 / 0.79) < 0.000000001, 'rate is USD per GBP');

	// Default currency EUR (value 1), USD value 1.08: a 50 EUR store total shown in JPY.
	$jpy = Gateway::invoiceAmount(50.0, 'JPY', 162.0, 0, 1.08);
	eq(8100.0, $jpy['order_amount'], 'JPY has no decimals');
	eq(54.0, $jpy['amount'], 'JPY converted to USD');

	ok(Gateway::invoiceAmount(10.0, 'GBP', 0.79, 2, 0.0) === null, 'no USD rate: no amount');
	ok(Gateway::invoiceAmount(0.0, 'USD', 1.0, 2, 1.0) === null, 'nothing to pay');
	ok(Gateway::invoiceAmount(10.0, 'US', 1.0, 2, 1.0) === null, 'bad currency code');
	ok(Gateway::invoiceAmount(10.0, 'GBP', 0.0, 2, 1.0) === null, 'no order currency value');

	// The check later must reproduce the amount exactly from the stored rate.
	mt_srand(7);

	for ($i = 0; $i < 500; $i++) {
		$total = mt_rand(1, 5000000) / 100;
		$value = mt_rand(1, 400000) / 1000;
		$amount = Gateway::invoiceAmount($total, 'XYZ', $value, 2, mt_rand(50, 200) / 100);
		$row = ['amount_currency' => $amount['amount_currency'], 'order_currency' => 'XYZ', 'rate' => number_format($amount['rate'], 12, '.', '')];
		eq($amount['amount'], Gateway::expectedAmount($row, $total, $value, 2), 'expected amount matches for ' . $total . ' at ' . $value);
	}
});

test('amount check: requested amount first, base amount for USD, EUR without the amount is unverifiable', function (): void {
	eq('match', Gateway::checkAmount(['requested_amount' => 12.34, 'amount_currency' => 'USD', 'base_amount' => 12.34], 12.34, 'USD'), 'USD match');
	eq('match', Gateway::checkAmount(['requested_amount' => 12.35, 'amount_currency' => 'USD', 'base_amount' => 12.35], 12.34, 'USD'), 'within 0.01');
	eq('mismatch', Gateway::checkAmount(['requested_amount' => 12.36, 'amount_currency' => 'USD'], 12.34, 'USD'), 'over 0.01');
	eq('mismatch', Gateway::checkAmount(['requested_amount' => 12.34, 'amount_currency' => 'USD', 'base_amount' => 11.34], 12.34, 'USD'), 'USD base amount must agree too');
	eq('mismatch', Gateway::checkAmount(['requested_amount' => 12.34, 'amount_currency' => 'EUR'], 12.34, 'USD'), 'currency must match the invoice');
	eq('match', Gateway::checkAmount(['requested_amount' => 92.0, 'amount_currency' => 'EUR', 'base_amount' => 99.36], 92.0, 'EUR'), 'EUR uses the EUR amount');
	eq('match', Gateway::checkAmount(['base_amount' => 12.34], 12.34, 'USD'), 'GET answer without requested_amount, USD');
	eq('mismatch', Gateway::checkAmount(['base_amount' => 11.34], 12.34, 'USD'), 'GET answer, wrong USD amount');
	eq('unverifiable', Gateway::checkAmount(['base_amount' => 99.36], 92.0, 'EUR'), 'GET answer without the EUR amount');
	eq('unverifiable', Gateway::checkAmount(['requested_amount' => null, 'amount_currency' => 'USD', 'base_amount' => 99.36], 92.0, 'EUR'), 'null requested amount');
	eq('unverifiable', Gateway::checkAmount([], 12.34, 'USD'), 'no amount at all');
	eq('match', Gateway::checkAmount(['requested_amount' => '12.34', 'amount_currency' => 'USD'], 12.34, 'USD'), 'numeric strings are read');
	eq('unverifiable', Gateway::checkAmount(['requested_amount' => [12.34], 'amount_currency' => 'USD'], 12.34, 'USD'), 'arrays are not amounts');
});

test('settings: validation, secrets kept when blank, defaults', function (): void {
	$statuses = [1, 2, 5, 7];
	$zones = [3];
	$post = [
		'payment_payvify_status'          => '1',
		'payment_payvify_title'           => 'Pay with crypto',
		'payment_payvify_description'     => 'Pay with USDC',
		'payment_payvify_api_key'         => ' ' . API_KEY . ' ',
		'payment_payvify_webhook_secret'  => SECRET,
		'payment_payvify_url'             => 'https://payvify.io/',
		'payment_payvify_rail'            => 'solana:USDC',
		'payment_payvify_order_status_id' => '1',
		'payment_payvify_paid_status_id'  => '2',
		'payment_payvify_geo_zone_id'     => '3',
		'payment_payvify_sort_order'      => '5',
		'payment_payvify_debug'           => '0'
	];

	$result = Gateway::validateSettings($post, [], $statuses, $zones);
	eq([], $result['errors'], 'valid settings');
	eq(API_KEY, $result['values']['payment_payvify_api_key'], 'key trimmed');
	eq('https://payvify.io', $result['values']['payment_payvify_url'], 'trailing slash stripped');
	ok(Gateway::isValidToken($result['values']['payment_payvify_cron_token']), 'a check token is made');

	$kept = Gateway::validateSettings(['payment_payvify_api_key' => '', 'payment_payvify_webhook_secret' => ''] + $post, ['payment_payvify_api_key' => API_KEY, 'payment_payvify_webhook_secret' => SECRET, 'payment_payvify_cron_token' => CRON_TOKEN], $statuses, $zones);
	eq([], $kept['errors'], 'blank secrets are fine when saved ones exist');
	eq(API_KEY, $kept['values']['payment_payvify_api_key'], 'saved key kept');
	eq(SECRET, $kept['values']['payment_payvify_webhook_secret'], 'saved secret kept');
	eq(CRON_TOKEN, $kept['values']['payment_payvify_cron_token'], 'saved check token kept');

	$bad = Gateway::validateSettings([
		'payment_payvify_api_key'         => 'pvf_test_' . str_repeat('a', 48),
		'payment_payvify_webhook_secret'  => 'whsec_' . str_repeat('A', 48),
		'payment_payvify_url'             => 'http://payvify.io',
		'payment_payvify_rail'            => 'base:BTC',
		'payment_payvify_order_status_id' => '2',
		'payment_payvify_paid_status_id'  => '2',
		'payment_payvify_geo_zone_id'     => '99',
		'payment_payvify_sort_order'      => 'first',
		'payment_payvify_title'           => ''
	] + $post, [], $statuses, $zones);

	foreach (['api_key' => 'api_key', 'webhook_secret' => 'webhook_secret', 'url' => 'url', 'rail' => 'rail', 'paid_status' => 'paid_status_same', 'geo_zone' => 'geo_zone', 'sort_order' => 'sort_order', 'title' => 'title'] as $field => $code) {
		eq($code, $bad['errors'][$field] ?? null, 'error for ' . $field);
	}

	$missing = Gateway::validateSettings(['payment_payvify_api_key' => '', 'payment_payvify_webhook_secret' => ''] + $post, [], $statuses, $zones);
	eq('api_key_required', $missing['errors']['api_key'] ?? null, 'enabling needs a key');
	eq('webhook_secret_required', $missing['errors']['webhook_secret'] ?? null, 'enabling needs a secret');

	$disabled = Gateway::validateSettings(['payment_payvify_status' => '0', 'payment_payvify_api_key' => '', 'payment_payvify_webhook_secret' => ''] + $post, [], $statuses, $zones);
	eq([], $disabled['errors'], 'a disabled extension can be saved without credentials');

	$local = Gateway::validateSettings(['payment_payvify_url' => 'http://host.docker.internal:4103/'] + $post, [], $statuses, $zones);
	eq('http://host.docker.internal:4103', $local['values']['payment_payvify_url'], 'http is accepted for host.docker.internal');

	$unknownStatus = Gateway::validateSettings(['payment_payvify_paid_status_id' => '42'] + $post, [], $statuses, $zones);
	eq('paid_status', $unknownStatus['errors']['paid_status'] ?? null, 'unknown status');

	$escapedTitle = Gateway::validateSettings(['payment_payvify_title' => 'Crypto &amp; stablecoins'] + $post, [], $statuses, $zones);
	eq([], $escapedTitle['errors'], 'escaped title length is measured on the text');
	eq('Crypto &amp; stablecoins', $escapedTitle['values']['payment_payvify_title'], 'title kept escaped, as OpenCart stores it');
});

test('Payvify URL: https only, local test hosts, normalized', function (): void {
	eq('https://payvify.io', Gateway::normalizeBaseUrl(' https://PAYVIFY.io/ '), 'case and slash');
	eq('https://payvify.io/api-base', Gateway::normalizeBaseUrl('https://payvify.io/api-base/'), 'path kept');
	eq('http://localhost:4103', Gateway::normalizeBaseUrl('http://localhost:4103'), 'localhost');
	eq('http://127.0.0.1:8099', Gateway::normalizeBaseUrl('http://127.0.0.1:8099/'), 'loopback');
	eq('', Gateway::normalizeBaseUrl('http://payvify.io'), 'plain http elsewhere');
	eq('', Gateway::normalizeBaseUrl('https://user:pass@payvify.io'), 'credentials');
	eq('', Gateway::normalizeBaseUrl('https://payvify.io/?x=1'), 'query');
	eq('', Gateway::normalizeBaseUrl('https://payvify.io/#x'), 'fragment');
	eq('', Gateway::normalizeBaseUrl('ftp://payvify.io'), 'scheme');
	eq('', Gateway::normalizeBaseUrl('https://payvify..io'), 'empty label');
	eq('', Gateway::normalizeBaseUrl('https://payvify.io:99999'), 'port');
	eq('', Gateway::normalizeBaseUrl('javascript:alert(1)'), 'javascript');
	ok(Gateway::isAuthoritativeBaseUrl('https://payvify.io'), 'https is trusted');
	ok(!Gateway::isAuthoritativeBaseUrl('http://payvify.io'), 'http is not');
	ok(Gateway::isSafeRedirectUrl('https://payvify.io/pay/inv_0123456789abcdef0123'), 'payment URL');
	ok(!Gateway::isSafeRedirectUrl('javascript:alert(1)'), 'no javascript: redirect');
	ok(!Gateway::isSafeRedirectUrl('http://evil.example/pay'), 'no plain http redirect');
	ok(!Gateway::isSafeRedirectUrl('https://payvify.io/pay/"><script>'), 'no markup');
});

test('API answers: created invoice, error summary, test connection', function (): void {
	$now = 1796032800;
	$created = Gateway::parseCreatedInvoice(['invoice_id' => 'inv_0123456789abcdef0123', 'payment_url' => 'https://payvify.io/pay/inv_0123456789abcdef0123', 'expires_at' => '2026-11-30T10:30:00.000Z'], $now);
	eq(['invoice_id' => 'inv_0123456789abcdef0123', 'payment_url' => 'https://payvify.io/pay/inv_0123456789abcdef0123', 'expires_at' => $now + 1800], $created, 'created invoice');
	ok(Gateway::parseCreatedInvoice(['invoice_id' => 'inv_x', 'payment_url' => 'https://payvify.io/pay/inv_x'], $now) === null, 'short id');
	ok(Gateway::parseCreatedInvoice(['invoice_id' => 'inv_0123456789abcdef0123', 'payment_url' => 'javascript:alert(1)'], $now) === null, 'unsafe payment URL');
	eq($now + 1800, Gateway::parseCreatedInvoice(['invoice_id' => 'inv_0123456789abcdef0123', 'payment_url' => 'https://payvify.io/pay/a'], $now)['expires_at'], 'missing expiry: 30 minutes');

	eq('HTTP 400: Validation failed (amount: Expected number)', Gateway::apiErrorSummary(400, '{"error":"Validation failed","issues":{"amount":["Expected number"]}}'), 'validation error');
	eq('HTTP 503 CHAIN_PAUSED: Paused', Gateway::apiErrorSummary(503, '{"error":"Paused","code":"CHAIN_PAUSED"}'), 'code');
	eq('HTTP 502', Gateway::apiErrorSummary(502, '<html>bad gateway</html>'), 'not JSON');
	eq('no answer (cURL error 7: refused)', Gateway::apiErrorSummary(0, '', 'cURL error 7: refused'), 'transport error');
	eq('HTTP 400: alert(1)', Gateway::apiErrorSummary(400, '{"error":"<script>alert(1)</script>"}'), 'markup removed');

	eq('valid', Gateway::connectionResult(400), '400 means the key is valid');
	eq('invalid_key', Gateway::connectionResult(401), '401');
	eq('suspended', Gateway::connectionResult(403), '403');
	eq('unreachable', Gateway::connectionResult(0), 'no answer');
	eq('unreachable', Gateway::connectionResult(500), '500');
	eq('unreachable', Gateway::connectionResult(201), 'anything else');
});

test('reuse window, replacement key and the check of a created invoice', function (): void {
	$now = 1796032800;
	ok(Gateway::isOpenInvoice(['status' => 'pending', 'expires_at' => $now + 121], $now, Gateway::REUSE_MARGIN), 'more than two minutes left');
	ok(!Gateway::isOpenInvoice(['status' => 'pending', 'expires_at' => $now + 120], $now, Gateway::REUSE_MARGIN), 'two minutes or less: replaced');
	ok(Gateway::isOpenInvoice(['status' => 'pending', 'expires_at' => $now + 5], $now), 'without a margin, open until it expires');
	ok(Gateway::isOpenInvoice(['status' => 'confirming', 'expires_at' => $now - 600], $now, Gateway::REUSE_MARGIN), 'confirming is open whatever its expiry');
	ok(!Gateway::isOpenInvoice(['status' => 'expired', 'expires_at' => $now + 600], $now), 'expired');

	$key = Gateway::returnKey(77, '', SECRET);
	ok(Gateway::isValidToken($key), 'a valid return key: ' . $key);
	eq($key, Gateway::returnKey(77, '', SECRET), 'the same for the same request');
	ok($key !== Gateway::returnKey(77, 'inv_0123456789abcdef0123', SECRET) && $key !== Gateway::returnKey(78, '', SECRET), 'differs per order and per replaced invoice');

	$request = ['order_id' => '77', 'metadata' => ['platform' => 'opencart', 'order_ref' => '77', 'store_url' => 'https://shop.test/']];
	eq('', Gateway::createdInvoiceMismatch(['order_id' => '77'], $request), 'same order');
	eq('', Gateway::createdInvoiceMismatch(['order_id' => '77', 'metadata' => $request['metadata']], $request), 'same order and shop');
	eq('it is the invoice of order 78, not 77', Gateway::createdInvoiceMismatch(['order_id' => '78'], $request), 'another order');
	eq('the answer names no order', Gateway::createdInvoiceMismatch([], $request), 'no order');
	eq('its store_url is https://b.test/, not https://shop.test/', Gateway::createdInvoiceMismatch(['order_id' => '77', 'metadata' => ['store_url' => 'https://b.test/']], $request), 'another shop');

	$body = Gateway::createRequestBody(Gateway::invoiceAmount(5.0, 'USD', 1.0, 2, 1.0), 1, 'Shop', 'a', 'b', '', ['platform_version' => '4', 'store_url' => 'x', 'replaces_invoice' => 'inv_0123456789abcdef0123']);
	eq('inv_0123456789abcdef0123', $body['metadata']['replaces_invoice'], 'replacement named');
	ok(!isset(Gateway::createRequestBody(Gateway::invoiceAmount(5.0, 'USD', 1.0, 2, 1.0), 1, 'Shop', 'a', 'b', '', ['platform_version' => '4', 'store_url' => 'x', 'replaces_invoice' => 'bad'])['metadata']['replaces_invoice']), 'only an invoice id');
});

test('create request body: fields, description limit, single coin', function (): void {
	$amount = Gateway::invoiceAmount(100.0, 'GBP', 0.79, 2, 1.0);
	$body = Gateway::createRequestBody($amount, 77, 'Tom &amp; Jerry\'s ' . str_repeat('very long shop name ', 20), 'https://shop.test/cb', 'https://shop.test/return', 'tron:USDT', ['platform_version' => '4.0.2.3', 'store_url' => 'https://shop.test/']);

	eq(100.0, $body['amount'], 'amount');
	eq('USD', $body['amount_currency'], 'currency');
	eq('77', $body['order_id'], 'order id is a string');
	ok(strlen($body['description']) <= 240 && str_starts_with($body['description'], "Order #77 at Tom & Jerry's very long"), 'description: ' . $body['description']);
	eq('tron', $body['network'], 'network');
	eq('USDT', $body['currency'], 'coin');
	eq(['platform', 'platform_version', 'plugin_version', 'order_ref', 'store_url', 'order_currency', 'order_total', 'exchange_rate'], array_keys($body['metadata']), 'metadata keys');
	eq('opencart', $body['metadata']['platform'], 'platform');
	eq('1.0.0', $body['metadata']['plugin_version'], 'plugin version');
	eq('77', $body['metadata']['order_ref'], 'order ref');

	$json = Gateway::encodeJson($body);
	ok(strpos($json, '"amount":100') !== false, 'amount is a JSON number: ' . $json);

	$choice = Gateway::createRequestBody(Gateway::invoiceAmount(5.0, 'USD', 1.0, 2, 1.0), 1, 'Shop', 'a', 'b', '', ['platform_version' => '4', 'store_url' => 'x']);
	ok(!isset($choice['network']) && !isset($choice['currency']), 'customer choice sends no network or currency');
	ok(!isset($choice['metadata']['exchange_rate']), 'no rate for USD orders');
});

test('order state: awaiting before paid (OpenCart counts Pending as processing)', function (): void {
	eq('awaiting', Gateway::orderState(0, [1], [5, 1, 2, 12, 3]), 'missing order');
	eq('awaiting', Gateway::orderState(1, [1], [5, 1, 2, 12, 3]), 'Pending is awaiting');
	eq('paid', Gateway::orderState(2, [1], [5, 1, 2, 12, 3]), 'Processing is paid');
	eq('closed', Gateway::orderState(7, [1], [5, 1, 2, 12, 3]), 'Canceled is closed');
});

test('package: no @ error suppression and no stray output in PHP files', function (): void {
	global $ext;

	$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($ext, FilesystemIterator::SKIP_DOTS));

	foreach ($it as $file) {
		if (substr((string)$file, -4) !== '.php') {
			continue;
		}

		$tokens = token_get_all((string)file_get_contents((string)$file));

		foreach ($tokens as $token) {
			ok($token !== '@', 'no @ in ' . $file . ' (OpenCart 4.0 redirects on suppressed warnings too)');

			if (is_array($token)) {
				ok($token[0] !== T_INLINE_HTML, 'no output outside <?php in ' . $file);
				ok($token[0] !== T_CLOSE_TAG, 'no closing tag in ' . $file);
			}
		}
	}
});

// ======================================================================
// Storefront: payment method and checkout
// ======================================================================

test('checkout: method shown for USD and EUR, in the OpenCart 4.0.2+ format', function (): void {
	$env = catalog_env();
	$env->load->model('extension/payvify/payment/payvify');
	$model = $env->registry->get('model_extension_payvify_payment_payvify');

	$env->session->data['currency'] = 'USD';
	$method = $model->getMethods(['country_id' => 222, 'zone_id' => 0]);
	eq(['code' => 'payvify', 'name' => 'Pay with crypto', 'option' => ['payvify' => ['code' => 'payvify.payvify', 'name' => 'Pay with crypto']], 'sort_order' => 3], $method, 'method shape');

	$env->session->data['currency'] = 'EUR';
	ok($model->getMethods() !== [], 'EUR');

	$env->session->data['currency'] = 'GBP';
	ok($model->getMethods() !== [], 'GBP with a USD rate');

	unset($env->currency->currencies['USD']);
	eq([], $model->getMethods(), 'GBP without a USD rate is hidden');

	$env->session->data['currency'] = 'USD';
	ok($model->getMethods() !== [], 'USD needs no rate');

	$env->cart->subscription = true;
	eq([], $model->getMethods(), 'hidden for subscriptions');
	$env->cart->subscription = false;

	$env->config->data['payment_payvify_webhook_secret'] = '';
	eq([], $model->getMethods(), 'hidden without a webhook secret');
	$env->config->data['payment_payvify_webhook_secret'] = SECRET;

	$env->config->data['payment_payvify_status'] = '0';
	eq([], $model->getMethods(), 'hidden when disabled');
	$env->config->data['payment_payvify_status'] = '1';

	$env->config->data['payment_payvify_geo_zone_id'] = '3';
	$env->db->pdo->exec('INSERT INTO `oc_zone_to_geo_zone` (`country_id`, `zone_id`, `geo_zone_id`) VALUES (222, 0, 3)');
	ok($model->getMethods(['country_id' => 222, 'zone_id' => 3563]) !== [], 'inside the geo zone');
	eq([], $model->getMethods(['country_id' => 81, 'zone_id' => 1]), 'outside the geo zone');
});

test('checkout: confirm creates the invoice, sets Pending with a note and redirects', function (): void {
	$env = catalog_env();
	$row = place_order($env, 1001, 12.3449);

	eq('https://pay.example.test/pay/' . $row['invoice_id'], $env->json()['redirect'], 'redirect to the payment page');

	$requests = array_values(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'POST'));
	eq(1, count($requests), 'one create request');

	$body = json_decode($requests[0]['body'], true);
	eq(12.34, $body['amount'], 'amount rounded to cents');
	eq('USD', $body['amount_currency'], 'USD');
	eq('1001', $body['order_id'], 'order id as a string');
	eq("Order #1001 at Tom & Jerry's Shop", $body['description'], 'description');
	eq('https://shop.test/index.php?route=extension/payvify/payment/payvify.callback', $body['callback_url'], 'callback URL');
	ok(preg_match('~^https://shop\.test/index\.php\?route=extension/payvify/payment/payvify\.return&order_id=1001&key=[a-f0-9]{32}$~', $body['success_url']) === 1, 'success URL: ' . $body['success_url']);
	ok(str_ends_with($body['success_url'], '&key=' . Gateway::returnKey(1001, '', SECRET)), 'the return key is derived, so a repeated request is the same request');
	ok(!isset($body['metadata']['replaces_invoice']), 'a first invoice replaces nothing');
	ok(!isset($body['network']) && !isset($body['currency']), 'customer chooses the coin by default');
	eq('opencart', $body['metadata']['platform'], 'metadata');
	eq('4.0.2.3', $body['metadata']['platform_version'], 'OpenCart version');
	ok(str_starts_with($requests[0]['user_agent'], 'Payvify-OpenCart/1.0.0'), 'user agent');

	eq('1', $env->order(1001)['order_status_id'], 'order is Pending');
	$history = $env->history(1001);
	eq(1, count($history), 'one note');
	ok(str_contains($history[0]['comment'], $row['invoice_id']) && str_contains($history[0]['comment'], '12.34 USD'), 'note names the invoice and amount');
	eq('0', $history[0]['notify'], 'not emailed separately');
	eq('pending', $row['status'], 'stored as pending');
	eq('12.34', number_format((float)$row['amount'], 2, '.', ''), 'stored amount');
});

test('checkout: a second click reuses the open invoice; an expired one is replaced', function (): void {
	$env = catalog_env();
	$first = place_order($env, 1002, 20.0);

	$env->catalog()->confirm();
	eq('https://pay.example.test/pay/' . $first['invoice_id'], $env->json()['redirect'], 'same payment page');
	eq(1, count($env->invoices(1002)), 'no second invoice');
	eq(1, count(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'POST')), 'no second create request');

	// Expired by this shop's clock only: Payvify is asked, its clock decides, the invoice is reused.
	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `expires_at` = " . (time() - 5) . " WHERE `order_id` = 1002");
	$env->catalog()->confirm();
	eq('https://pay.example.test/pay/' . $first['invoice_id'], $env->json()['redirect'], 'still open at Payvify: reused');
	eq(1, count($env->invoices(1002)), 'no second invoice');
	ok((int)$env->invoices(1002)[0]['expires_at'] > time() + 1500, 'expiry taken from Payvify');

	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `expires_at` = " . (time() - 5) . " WHERE `order_id` = 1002");
	fake_set_invoice($first['invoice_id'], ['status' => 'expired']);
	$env->catalog()->confirm();

	$rows = $env->invoices(1002);
	eq(2, count($rows), 'a new invoice after expiry');
	eq('expired', $rows[0]['status'], 'the old one is expired');
	eq('https://pay.example.test/pay/' . $rows[1]['invoice_id'], $env->json()['redirect'], 'new payment page');
	eq('1', $env->order(1002)['order_status_id'], 'still Pending');
	$posts = array_values(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'POST'));
	eq($first['invoice_id'], json_decode(end($posts)['body'], true)['metadata']['replaces_invoice'], 'the new request names the invoice it replaces');
});

test('checkout: an invoice with less than two minutes left is replaced, with a full payment window', function (): void {
	$env = catalog_env();
	$first = place_order($env, 1012, 20.0);
	$soon = time() + 60;
	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `expires_at` = " . $soon . " WHERE `order_id` = 1012");
	fake_set_invoice($first['invoice_id'], ['expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', $soon)]);

	$env->catalog()->confirm();

	$rows = $env->invoices(1012);
	eq(2, count($rows), 'a new invoice');
	ok((int)$rows[1]['expires_at'] > time() + 1500, 'with a full window');
	eq('https://pay.example.test/pay/' . $rows[1]['invoice_id'], $env->json()['redirect'], 'sent to the new one');
	$requests = fake_requests();
	eq(['POST', 'GET', 'POST'], array_column($requests, 'method'), 'Payvify asked first');
	$body = json_decode($requests[2]['body'], true);
	eq($first['invoice_id'], $body['metadata']['replaces_invoice'], 'names the invoice it replaces');
	ok(str_ends_with($body['success_url'], '&key=' . Gateway::returnKey(1012, $first['invoice_id'], SECRET)), 'its own return key');
	ok(str_contains(last_note($env, 1012), 'created'), 'created note: ' . last_note($env, 1012));
});

test('checkout: a repeated confirm whose answer was lost gets the same invoice back (200), stored once, never noted as created', function (): void {
	$env = catalog_env();
	$first = place_order($env, 1013, 20.0);
	// The first answer never reached the shop: no row, the order still a missing order.
	$env->db->pdo->exec("DELETE FROM `oc_payvify_order` WHERE `order_id` = 1013");
	$env->db->pdo->exec("DELETE FROM `oc_order_history` WHERE `order_id` = 1013");
	$env->db->pdo->exec("UPDATE `oc_order` SET `order_status_id` = 0 WHERE `order_id` = 1013");

	$env->catalog()->confirm();

	eq('https://pay.example.test/pay/' . $first['invoice_id'], $env->json()['redirect'], 'the same invoice');
	$rows = $env->invoices(1013);
	eq(1, count($rows), 'stored once');
	eq($first['invoice_id'], $rows[0]['invoice_id'], 'that invoice');
	eq('1', $env->order(1013)['order_status_id'], 'Pending');
	$history = $env->history(1013);
	eq(1, count($history), 'one note');
	ok(str_contains($history[0]['comment'], 'was already open for this order') && !str_contains($history[0]['comment'], 'created'), 'no "created" note: ' . $history[0]['comment']);
	eq(1, count(fake_invoice_files()), 'Payvify made one invoice');
});

test('checkout: a 200 with an invoice the order already has keeps its row and adds nothing', function (): void {
	$env = catalog_env();
	$first = place_order($env, 1014, 20.0);
	$soon = time() + 60;
	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `expires_at` = " . $soon . " WHERE `order_id` = 1014");
	fake_set_invoice($first['invoice_id'], ['expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', $soon)]);
	fake_config(['create_answer' => ['status' => 200, 'body' => ['invoice_id' => $first['invoice_id'], 'order_id' => '1014', 'status' => 'pending', 'payment_url' => 'https://pay.example.test/pay/' . $first['invoice_id'], 'expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', $soon)]]]);

	$env->catalog()->confirm();

	eq('https://pay.example.test/pay/' . $first['invoice_id'], $env->json()['redirect'] ?? null, 'sent to it: ' . json_encode($env->json()));
	eq(1, count($env->invoices(1014)), 'no second row (the unique invoice id is never hit)');
	eq(1, count($env->history(1014)), 'no new note');
});

test('checkout: an answer for another order or another shop is never stored', function (): void {
	$env = catalog_env();
	$env->addOrder(1015, 10.0);
	$answer = ['invoice_id' => 'inv_0123456789abcdef0123', 'order_id' => '9999', 'status' => 'pending', 'payment_url' => 'https://pay.example.test/pay/inv_0123456789abcdef0123'];
	fake_config(['create_answer' => ['status' => 200, 'body' => $answer]]);
	$env->catalog()->confirm();
	eq('We could not start the crypto payment. Please try again or choose another payment method.', $env->json()['error'] ?? null, 'another order: refused');
	ok(str_contains(logs(), 'it is the invoice of order 9999, not 1015') && str_contains(logs(), 'Each shop must use its own Payvify store and API key'), 'logged: ' . logs());

	$answer['order_id'] = '1015';
	$answer['metadata'] = ['platform' => 'opencart', 'order_ref' => '1015', 'store_url' => 'https://other-shop.example/'];
	fake_config(['create_answer' => ['status' => 200, 'body' => $answer]]);
	$env->catalog()->confirm();
	eq('We could not start the crypto payment. Please try again or choose another payment method.', $env->json()['error'] ?? null, 'another shop: refused');
	ok(str_contains(logs(), 'its store_url is https://other-shop.example/'), 'store named');
	eq([], $env->invoices(1015), 'nothing stored');
	eq('0', $env->order(1015)['order_status_id'], 'order untouched');

	$answer['metadata']['store_url'] = 'https://shop.test/';
	fake_config(['create_answer' => ['status' => 200, 'body' => $answer]]);
	$env->catalog()->confirm();
	eq('https://pay.example.test/pay/inv_0123456789abcdef0123', $env->json()['redirect'] ?? null, 'this shop and order: accepted');
});

test('checkout: a payment found by the check before a new invoice is not paid twice', function (): void {
	$env = catalog_env();
	$first = place_order($env, 1016, 20.0);
	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `expires_at` = " . (time() + 30) . " WHERE `order_id` = 1016");
	fake_set_invoice($first['invoice_id'], ['status' => 'paid', 'network' => 'base', 'currency' => 'USDC', 'pay_amount' => '20.00', 'tx_hash' => '0x' . str_repeat('ab', 32)]);

	$env->catalog()->confirm();

	ok(str_contains((string)($env->json()['redirect'] ?? ''), 'checkout/success'), 'to the success page: ' . json_encode($env->json()));
	eq('2', $env->order(1016)['order_status_id'], 'Processing');
	eq(1, count($env->invoices(1016)), 'no new invoice');
	eq(1, count(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'POST')), 'no second create request');
});

test('checkout: when the order total changes the open invoice is replaced, never paid', function (): void {
	$env = catalog_env();
	$first = place_order($env, 1003, 20.0);

	// An admin edit changes the total while the invoice is open.
	$env->db->pdo->exec("UPDATE `oc_order` SET `total` = '25.0000' WHERE `order_id` = 1003");
	$env->cartModel->total = 25.0;
	$env->catalog()->confirm();

	$rows = $env->invoices(1003);
	eq(2, count($rows), 'new invoice for the new total');
	eq('replaced', $rows[0]['status'], 'old one replaced');
	eq('25.00', number_format((float)$rows[1]['amount'], 2, '.', ''), 'new amount');

	// A late payment of the old invoice is noted, not applied.
	[$status, $json] = signed_webhook($env, webhook_body($first));
	eq(200, $status, 'answered');
	eq('amount_review', $json['result'], 'old invoice paid with the old amount');
	eq('1', $env->order(1003)['order_status_id'], 'order not marked paid');
});

test('checkout: a non-USD order is converted with OpenCart rates and the rate is saved', function (): void {
	$env = catalog_env();
	$row = place_order($env, 1004, 100.0, 'GBP', 0.79);

	$body = json_decode(array_values(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'POST'))[0]['body'], true);
	ok(is_int($body['amount']) || is_float($body['amount']), 'amount is a JSON number');
	eq(100.0, (float)$body['amount'], 'USD amount');
	eq('USD', $body['amount_currency'], 'sent as USD');
	eq('GBP', $body['metadata']['order_currency'], 'order currency in metadata');
	eq('79.00', $body['metadata']['order_total'], 'order total in metadata');

	eq('GBP', $row['order_currency'], 'order currency stored');
	ok(abs((float)$row['rate'] - 1.265822784810) < 0.000000000001, 'rate stored: ' . $row['rate']);
	ok(str_contains($env->history(1004)[0]['comment'], '79.00 GBP converted at 1 GBP = 1.26582278481 USD'), 'note explains the conversion: ' . $env->history(1004)[0]['comment']);

	// The webhook check uses the stored rate.
	[$status, $json] = signed_webhook($env, webhook_body($row));
	eq('paid', $json['result'], 'converted order paid');
	eq('2', $env->order(1004)['order_status_id'], 'Processing');
});

test('checkout: no USD rate for the order currency means no invoice', function (): void {
	$env = catalog_env();
	unset($env->currency->currencies['USD']);
	$env->addOrder(1005, 100.0, 'GBP', 0.79);

	$env->catalog()->confirm();

	eq('Crypto payments are not available in this currency. Please choose another currency or payment method.', $env->json()['error'] ?? null, 'customer message');
	eq([], fake_requests(), 'nothing sent to Payvify');
	eq('0', $env->order(1005)['order_status_id'], 'order untouched');
	ok(str_contains(logs(), 'no USD exchange rate'), 'admin log explains it');
});

test('checkout: an API failure shows the short message, logs status and error, changes nothing', function (): void {
	$env = catalog_env();
	fake_reset(['create_status' => 503]);
	$env->addOrder(1006, 10.0);

	$env->catalog()->confirm();

	eq('We could not start the crypto payment. Please try again or choose another payment method.', $env->json()['error'] ?? null, 'customer message');
	eq('0', $env->order(1006)['order_status_id'], 'order still a missing order');
	eq([], $env->invoices(1006), 'no invoice stored');
	ok(str_contains(logs(), 'HTTP 503 CHECKOUT_PAUSED: Forced failure for the test'), 'status and error logged: ' . logs());

	$env->config->data['payment_payvify_api_key'] = 'pvf_live_' . str_repeat('9', 48);
	fake_reset();
	$env->catalog()->confirm();
	ok(str_contains(logs(), 'HTTP 401: Invalid API key.'), 'wrong key logged');
});

test('checkout: single coin setting sends network and currency', function (): void {
	$env = catalog_env();
	$env->config->data['payment_payvify_rail'] = 'solana:USDC';
	place_order($env, 1007, 15.0);

	$body = json_decode(array_values(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'POST'))[0]['body'], true);
	eq('solana', $body['network'], 'network');
	eq('USDC', $body['currency'], 'currency');
});

test('checkout: refuses other payment methods, closed orders and a cart that changed', function (): void {
	$env = catalog_env();
	$env->addOrder(1008, 10.0);
	$env->session->data['payment_method'] = ['name' => 'Cash', 'code' => 'cod.cod'];
	$env->catalog()->confirm();
	eq('Please choose the crypto payment method again.', $env->json()['error'] ?? null, 'wrong session method');

	$env->session->data['payment_method'] = ['name' => 'Crypto', 'code' => 'payvify.payvify'];
	$env->db->pdo->exec("UPDATE `oc_order` SET `order_status_id` = 7 WHERE `order_id` = 1008");
	$env->catalog()->confirm();
	eq('This order can no longer be paid. Please contact the store.', $env->json()['error'] ?? null, 'cancelled order');

	$env->db->pdo->exec("UPDATE `oc_order` SET `order_status_id` = 1 WHERE `order_id` = 1008");
	$env->cartModel->total = 30.0;
	$env->catalog()->confirm();
	ok(str_contains($env->json()['redirect'] ?? '', 'route=checkout/cart'), 'back to the cart');
	ok(!isset($env->session->data['order_id']), 'stale order dropped from the session');
	eq('Your cart changed after you started the payment. Please confirm your order again.', $env->session->data['error'] ?? null, 'cart message');
	eq([], fake_requests(), 'no invoice for a stale order');

	unset($env->session->data['order_id']);
	$env->catalog()->confirm();
	eq('Your order could not be found. Please go back to the cart and try again.', $env->json()['error'] ?? null, 'no order in the session');
});

// ======================================================================
// Webhook
// ======================================================================

test('webhook: missing or wrong signature is 401 and changes nothing', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2001, 12.34);
	$raw = json_encode(webhook_body($row));

	[$status] = send_webhook($env, $raw, null);
	eq(401, $status, 'missing header');

	[$status] = send_webhook($env, $raw, 'sha256=' . str_repeat('0', 64));
	eq(401, $status, 'wrong signature');

	[$status] = send_webhook($env, $raw, Gateway::sign($raw, 'whsec_' . str_repeat('1', 48)));
	eq(401, $status, 'signed with another secret');

	$env->config->data['payment_payvify_webhook_secret'] = '';
	[$status] = send_webhook($env, $raw, Gateway::sign($raw, SECRET));
	eq(401, $status, 'no secret configured');

	[$status] = send_webhook($env, $raw, Gateway::sign($raw, SECRET), 'GET');
	eq(405, $status, 'GET is not accepted');

	eq('1', $env->order(2001)['order_status_id'], 'still Pending');
	eq('pending', $env->invoices(2001)[0]['status'], 'invoice untouched');
});

test('webhook: malformed JSON 400, stale or missing timestamp 400', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2002, 12.34);

	[$status] = send_webhook($env, '{"status":"paid"', Gateway::sign('{"status":"paid"', SECRET));
	eq(400, $status, 'malformed JSON');

	[$status] = send_webhook($env, '[1,2]', Gateway::sign('[1,2]', SECRET));
	eq(400, $status, 'a JSON list');

	[$status, $json] = signed_webhook($env, webhook_body($row, ['timestamp' => gmdate('Y-m-d\TH:i:s.000\Z', time() - 3600)]));
	eq(400, $status, 'one hour old');
	eq('Missing or stale timestamp.', $json['error'], 'message');

	$body = webhook_body($row);
	unset($body['timestamp']);
	[$status] = signed_webhook($env, $body);
	eq(400, $status, 'no timestamp');

	eq('1', $env->order(2002)['order_status_id'], 'still Pending');
});

test('webhook: invoice id must be the one stored for the order (400)', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2003, 12.34);
	$other = place_order($env, 2004, 12.34);

	[$status, $json] = signed_webhook($env, webhook_body($row, ['invoice_id' => 'inv_' . str_repeat('9', 20)]));
	eq(400, $status, 'unknown invoice');
	eq('This invoice does not belong to this order.', $json['error'], 'message');

	[$status] = signed_webhook($env, webhook_body($row, ['invoice_id' => $other['invoice_id']]));
	eq(400, $status, 'invoice of another order');

	[$status] = signed_webhook($env, webhook_body($row, ['order_id' => 2003]));
	eq(200, $status, 'an integer order id is read as the same order');

	eq('2', $env->order(2003)['order_status_id'], 'paid');
	eq('1', $env->order(2004)['order_status_id'], 'the other order is untouched');
});

test('webhook: paid marks the order paid exactly once, with the transaction id and note', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2005, 12.34);
	$body = webhook_body($row);

	[$status, $json] = signed_webhook($env, $body);
	eq(200, $status, 'accepted');
	eq('paid', $json['result'], 'paid');

	$order = $env->order(2005);
	eq('2', $order['order_status_id'], 'Processing');
	eq('0x' . str_repeat('ab', 32), $order['transaction_id'], 'transaction id');

	$history = $env->history(2005);
	eq('Payvify payment confirmed: 12.34 USDC on Base. Transaction: 0x' . str_repeat('ab', 32), end($history)['comment'], 'note');
	eq('2', end($history)['order_status_id'], 'note on the paid status');

	$invoice = $env->invoices(2005)[0];
	eq('paid', $invoice['status'], 'invoice paid');
	eq('base', $invoice['paid_network'], 'network stored');
	eq('USDC', $invoice['paid_currency'], 'coin stored');

	$count = count($env->history(2005));

	[$status, $json] = signed_webhook($env, $body);
	eq(200, $status, 'second delivery answered');
	eq('already_processed', $json['result'], 'second delivery is a no-op');
	eq($count, count($env->history(2005)), 'no second note');
});

test('webhook: amount mismatch adds a review note once and does not change the order', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2006, 12.34);

	[$status, $json] = signed_webhook($env, webhook_body($row, ['requested_amount' => 11.34, 'base_amount' => 11.34]));
	eq(200, $status, 'answered');
	eq('amount_review', $json['result'], 'review');
	eq('1', $env->order(2006)['order_status_id'], 'still Pending');

	$history = $env->history(2006);
	ok(str_contains(end($history)['comment'], 'needs a manual check') && str_contains(end($history)['comment'], '11.34 USD') && str_contains(end($history)['comment'], '12.34 USD'), 'note: ' . end($history)['comment']);

	$count = count($history);
	[$status, $json] = signed_webhook($env, webhook_body($row, ['requested_amount' => 11.34, 'base_amount' => 11.34]));
	eq('already_processed', $json['result'], 'no second note');
	eq($count, count($env->history(2006)), 'one note only');

	// A USD invoice whose base amount disagrees is a mismatch even with the right requested amount.
	$second = place_order($env, 2007, 12.34);
	[$status, $json] = signed_webhook($env, webhook_body($second, ['base_amount' => 11.34, 'tx_hash' => null]));
	eq('amount_review', $json['result'], 'tampered base amount');
	eq('1', $env->order(2007)['order_status_id'], 'not paid');
	eq('Payvify payment needs a manual check: invoice ' . $second['invoice_id'] . ' was paid with 12.34 USD (USD value 11.34), but the order total is 12.34 USD. The order status was not changed. Transaction: not reported', last_note($env, 2007), 'the note shows the figure that disagrees');
});

test('webhook: expired adds a note once and leaves the order waiting; the customer can pay again', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2008, 12.34);

	[$status, $json] = signed_webhook($env, webhook_body($row, ['event' => 'invoice.expired', 'status' => 'expired']));
	eq(200, $status, 'answered');
	eq('expired', $json['result'], 'expired');
	eq('1', $env->order(2008)['order_status_id'], 'still Pending');

	$history = $env->history(2008);
	eq('Payvify invoice expired without payment (' . $row['invoice_id'] . ').', end($history)['comment'], 'note');

	$count = count($history);
	signed_webhook($env, webhook_body($row, ['event' => 'invoice.expired', 'status' => 'expired']));
	eq($count, count($env->history(2008)), 'no second note');

	foreach (['pending', 'confirming'] as $other) {
		[$status, $json] = signed_webhook($env, webhook_body($row, ['event' => 'invoice.' . $other, 'status' => $other]));
		eq(200, $status, $other . ' answered');
	}

	eq($count, count($env->history(2008)), 'pending and confirming add no note');

	$env->catalog()->confirm();
	eq(2, count($env->invoices(2008)), 'retry makes a new invoice');
});

test('webhook: EUR orders use the EUR amount; without it the payment is noted, not applied', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2009, 100.0, 'EUR', 0.92);
	eq('EUR', $row['amount_currency'], 'EUR invoice');

	[$status, $json] = signed_webhook($env, webhook_body($row, ['base_amount' => 99.36, 'requested_amount' => null, 'amount_currency' => 'USD']));
	eq('unverified', $json['result'], 'no EUR amount in the update');
	eq('1', $env->order(2009)['order_status_id'], 'not applied');
	ok(str_contains(last_note($env, 2009), 'did not include the EUR amount'), 'note');

	[$status, $json] = signed_webhook($env, webhook_body($row, ['base_amount' => 99.36, 'requested_amount' => 92.0, 'amount_currency' => 'EUR']));
	eq('paid', $json['result'], 'the signed EUR amount completes it');
	eq('2', $env->order(2009)['order_status_id'], 'Processing');
});

test('webhook: a payment for a cancelled order is noted for review, the order is not reopened', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2010, 12.34);
	$env->db->pdo->exec("UPDATE `oc_order` SET `order_status_id` = 7 WHERE `order_id` = 2010");

	[$status, $json] = signed_webhook($env, webhook_body($row));
	eq(200, $status, 'answered');
	eq('closed_review', $json['result'], 'review');
	eq('7', $env->order(2010)['order_status_id'], 'still Canceled');
	ok(str_contains(last_note($env, 2010), 'but the order is Canceled'), 'note');
	eq('review', $env->invoices(2010)[0]['status'], 'invoice flagged');
});

test('webhook: a second payment for a paid order is flagged as a duplicate', function (): void {
	$env = catalog_env();
	$first = place_order($env, 2011, 12.34);
	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `expires_at` = " . (time() - 5) . " WHERE `order_id` = 2011");
	fake_set_invoice($first['invoice_id'], ['status' => 'expired']);
	$env->catalog()->confirm();
	$second = $env->invoices(2011)[1];

	signed_webhook($env, webhook_body($first));
	[$status, $json] = signed_webhook($env, webhook_body($second, ['tx_hash' => '0x' . str_repeat('cd', 32)]));

	eq('duplicate', $json['result'], 'duplicate');
	ok(str_contains(last_note($env, 2011), 'A second Payvify payment'), 'note');
	eq('2', $env->order(2011)['order_status_id'], 'still Processing');
});

test('webhook: a database failure answers 500 and gives the payment back for a retry', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2012, 12.34);

	$env->orders->failHistory = true;
	[$status] = signed_webhook($env, webhook_body($row));
	eq(500, $status, '500 so Payvify retries');
	eq('pending', $env->invoices(2012)[0]['status'], 'claim given back');

	$env->orders->failHistory = false;
	[$status, $json] = signed_webhook($env, webhook_body($row));
	eq('paid', $json['result'], 'the retry succeeds');
});

test('webhook: values copied into notes are cleaned (notes are printed without escaping)', function (): void {
	$env = catalog_env();
	$row = place_order($env, 2013, 12.34);

	signed_webhook($env, webhook_body($row, ['tx_hash' => '<script>alert(1)</script>', 'network' => '<b>x</b>', 'currency' => 'us"dc', 'pay_amount' => '1<2']));

	$comment = last_note($env, 2013);
	ok(strpos($comment, '<') === false && strpos($comment, '"') === false, 'no markup in the note: ' . $comment);
});

// ======================================================================
// Return page and scheduled checks
// ======================================================================

test('return page: paid on check goes to the success page; open goes back to pay; expired to the cart', function (): void {
	$env = catalog_env();
	$row = place_order($env, 3001, 12.34);

	$env->request->get = ['order_id' => '3001', 'key' => $row['return_key']];

	try {
		$env->catalog()->return();
		ok(false, 'redirects');
	} catch (Redirect $redirect) {
		eq('https://pay.example.test/pay/' . $row['invoice_id'], $redirect->url, 'open invoice: back to the payment page');
	}

	// The real GET has no amount_currency or requested_amount once a coin is chosen.
	fake_set_invoice($row['invoice_id'], ['status' => 'paid', 'network' => 'polygon', 'currency' => 'USDT', 'pay_amount' => '12.34', 'tx_hash' => '0x' . str_repeat('12', 32)], ['amount_currency', 'requested_amount']);

	try {
		$env->catalog()->return();
		ok(false, 'redirects');
	} catch (Redirect $redirect) {
		ok(str_contains($redirect->url, 'route=checkout/success'), 'success page: ' . $redirect->url);
	}

	eq('2', $env->order(3001)['order_status_id'], 'paid from the return check');
	ok(str_contains(last_note($env, 3001), '12.34 USDT on Polygon'), 'note');

	$expired = place_order($env, 3002, 5.0);
	fake_set_invoice($expired['invoice_id'], ['status' => 'expired']);
	$env->request->get = ['order_id' => '3002', 'key' => $expired['return_key']];

	try {
		$env->catalog()->return();
		ok(false, 'redirects');
	} catch (Redirect $redirect) {
		ok(str_contains($redirect->url, 'route=checkout/cart'), 'expired: cart');
	}

	ok(str_contains($env->session->data['error'] ?? '', 'payment window closed'), 'cart message');

	$env->request->get = ['order_id' => '3001', 'key' => str_repeat('0', 32)];

	try {
		$env->catalog()->return();
		ok(false, 'redirects');
	} catch (Redirect $redirect) {
		ok(str_contains($redirect->url, 'route=common/home'), 'wrong key: home page, nothing checked');
	}
});

test('scheduled check: token required, applies paid from GET, at most 20 per run, 48 hours, throttled', function (): void {
	$env = catalog_env();

	$controller = $env->catalog();
	$controller->cron();
	eq(403, $controller->status, 'no token');

	$env->request->get = ['token' => str_repeat('f', 32)];
	$controller = $env->catalog();
	$controller->cron();
	eq(403, $controller->status, 'wrong token');

	$rows = [];

	for ($i = 1; $i <= 25; $i++) {
		$rows[] = place_order($env, 4000 + $i, 10.0 + $i);
	}

	$paid = $rows[0];
	fake_set_invoice($paid['invoice_id'], ['status' => 'paid', 'network' => 'bitcoin', 'currency' => 'BTC', 'pay_amount' => '0.00011580', 'tx_hash' => str_repeat('a1', 32)], ['amount_currency', 'requested_amount']);

	$old = place_order($env, 4100, 9.0);
	$env->db->pdo->exec("UPDATE `oc_payvify_order` SET `created_at` = " . (time() - 49 * 3600) . " WHERE `order_id` = 4100");
	fake_set_invoice($old['invoice_id'], ['status' => 'paid', 'tx_hash' => str_repeat('b2', 32)], ['amount_currency', 'requested_amount']);

	file_put_contents($GLOBALS['fake'] . '/requests.jsonl', '');

	$env->request->get = ['token' => CRON_TOKEN];
	$controller = $env->catalog();
	$controller->cron();
	eq(200, $controller->status, 'valid token');

	$summary = $env->json();
	eq(20, $summary['checked'], 'at most 20 per run');
	eq(1, $summary['paid'], 'one paid');
	eq('2', $env->order(4001)['order_status_id'], 'paid order is Processing');
	ok(str_contains(last_note($env, 4001), '0.00011580 BTC on Bitcoin'), 'BTC note');
	eq('1', $env->order(4100)['order_status_id'], 'invoices older than 48 hours are not checked');
	eq(20, count(array_filter(fake_requests(), static fn (array $r): bool => $r['method'] === 'GET')), '20 GET requests');
	ok(!in_array(true, array_column(fake_requests(), 'has_key'), true), 'GET sends no API key');
	ok(in_array('Access-Control-Allow-Origin: *', $env->response->headers, true), 'callable from the admin order page');

	$controller = $env->catalog();
	$controller->cron();
	eq('A check ran less than a minute ago.', $env->json()['skipped'] ?? null, 'throttled');

	// OpenCart's own cron calls it with arguments and no token; the next run checks the rest.
	$env->request->get = [];
	$env->cache->data = [];
	$env->catalog()->cron(7, 'payvify', 'hour', '2026-11-30 10:00:00', '2026-11-30 10:00:00');
	eq('', $env->response->output, 'internal run prints nothing');

	$checked = array_filter($env->db->all('SELECT `checked_at` FROM `oc_payvify_order` WHERE `order_id` BETWEEN 4001 AND 4025'), static fn (array $r): bool => (int)$r['checked_at'] > 0);
	eq(25, count($checked), 'the second run checked the five left over first, so all 25 have been checked');
});

test('scheduled check: one order from the admin page; a wrong order id in the answer is refused', function (): void {
	$env = catalog_env();
	$row = place_order($env, 4200, 30.0);
	place_order($env, 4201, 31.0);

	fake_set_invoice($row['invoice_id'], ['status' => 'paid', 'order_id' => '9999', 'tx_hash' => str_repeat('c3', 32)]);

	$env->request->get = ['token' => CRON_TOKEN, 'order_id' => '4200'];
	$controller = $env->catalog();
	$controller->cron();
	eq(1, $env->json()['checked'], 'only that order');
	eq(1, $env->json()['failed'], 'refused');
	eq('1', $env->order(4200)['order_status_id'], 'not applied to the wrong order');

	fake_set_invoice($row['invoice_id'], ['order_id' => '4200']);
	$env->catalog()->cron();
	eq('2', $env->order(4200)['order_status_id'], 'applied when the order matches');
});

test('scheduled check: http to anything but a local test host is never trusted', function (): void {
	$env = catalog_env();
	$row = place_order($env, 4300, 10.0);
	$env->config->data['payment_payvify_url'] = 'http://payvify.io';

	$env->load->model('extension/payvify/payment/payvify');
	eq('not_checked', $env->registry->get('model_extension_payvify_payment_payvify')->checkInvoice($row, 'test'), 'not checked');
});

// ======================================================================
// Admin
// ======================================================================

test('admin: save validates, keeps saved secrets and refuses without permission', function (): void {
	$env = admin_env();
	$env->settings->settings = ['payment_payvify_api_key' => API_KEY, 'payment_payvify_webhook_secret' => SECRET, 'payment_payvify_cron_token' => CRON_TOKEN];
	$env->request->server['REQUEST_METHOD'] = 'POST';
	$env->request->post = [
		'payment_payvify_status'          => '1',
		'payment_payvify_title'           => 'Pay with crypto',
		'payment_payvify_description'     => '',
		'payment_payvify_api_key'         => '',
		'payment_payvify_webhook_secret'  => '',
		'payment_payvify_url'             => 'https://payvify.io/',
		'payment_payvify_rail'            => '',
		'payment_payvify_order_status_id' => '1',
		'payment_payvify_paid_status_id'  => '2',
		'payment_payvify_geo_zone_id'     => '0',
		'payment_payvify_sort_order'      => '1',
		'payment_payvify_debug'           => '0'
	];

	$env->admin()->save();
	eq('Payvify settings saved.', $env->json()['success'] ?? null, 'saved');
	eq(API_KEY, $env->settings->settings['payment_payvify_api_key'], 'key kept');
	eq(SECRET, $env->settings->settings['payment_payvify_webhook_secret'], 'secret kept');
	eq('https://payvify.io', $env->settings->settings['payment_payvify_url'], 'URL normalized');

	$env->request->post['payment_payvify_api_key'] = 'not-a-key';
	$env->request->post['payment_payvify_paid_status_id'] = '1';
	$env->admin()->save();
	$json = $env->json();
	eq('Please check the highlighted fields.', $json['error']['warning'] ?? null, 'warning');
	ok(isset($json['error']['api_key'], $json['error']['paid_status']), 'field errors keyed for #input-api-key and #input-paid-status');
	eq(API_KEY, $env->settings->settings['payment_payvify_api_key'], 'nothing saved on error');

	$env->user->allowed = false;
	$env->admin()->save();
	eq('You do not have permission to change the Payvify settings.', $env->json()['error']['warning'] ?? null, 'permission');

	$env->user->allowed = true;
	$env->request->server['REQUEST_METHOD'] = 'GET';
	$env->admin()->save();
	ok(isset($env->json()['error']['warning']), 'GET refused');
});

test('admin: Test connection reads 400 as valid, 401 invalid, 403 suspended, else unreachable', function (): void {
	$env = admin_env();
	$env->request->server['REQUEST_METHOD'] = 'POST';

	$env->request->post = ['payment_payvify_api_key' => API_KEY, 'payment_payvify_url' => FAKE_URL];
	$env->admin()->test();
	eq('Connected. Payvify accepted the API key.', $env->json()['success'] ?? null, '400 means valid');
	$last = fake_requests();
	eq('{}', end($last)['body'], 'posts {}');

	$env->request->post = ['payment_payvify_api_key' => 'pvf_live_' . str_repeat('1', 48), 'payment_payvify_url' => FAKE_URL];
	$env->admin()->test();
	ok(str_contains($env->json()['error'] ?? '', 'rejected the API key'), '401');

	$env->request->post = ['payment_payvify_api_key' => SUSPENDED_KEY, 'payment_payvify_url' => FAKE_URL];
	$env->admin()->test();
	ok(str_contains($env->json()['error'] ?? '', 'suspended'), '403');

	$env->request->post = ['payment_payvify_api_key' => API_KEY, 'payment_payvify_url' => 'http://127.0.0.1:9'];
	$env->admin()->test();
	ok(str_contains($env->json()['error'] ?? '', 'could not be reached'), 'no answer');

	$env->settings->settings = ['payment_payvify_api_key' => API_KEY, 'payment_payvify_url' => FAKE_URL];
	$env->request->post = ['payment_payvify_api_key' => '', 'payment_payvify_url' => ''];
	$env->admin()->test();
	ok(isset($env->json()['success']), 'falls back to the saved key and URL');

	$env->request->post = ['payment_payvify_api_key' => 'bad', 'payment_payvify_url' => FAKE_URL];
	$env->admin()->test();
	ok(str_contains($env->json()['error'] ?? '', 'must start with pvf_live_'), 'format checked before sending');
});

test('admin: install creates the table, defaults and the hourly check; uninstall keeps the data', function (): void {
	$env = admin_env();
	$env->db->pdo->exec('DROP TABLE `oc_payvify_order`');

	$env->admin()->install();

	$env->load->model('extension/payvify/payment/payvify');
	ok($env->registry->get('model_extension_payvify_payment_payvify')->tableExists(), 'table created');
	eq('0', $env->settings->settings['payment_payvify_status'], 'disabled until configured');
	eq('Pay with crypto', $env->settings->settings['payment_payvify_title'], 'default title');
	eq('https://payvify.io', $env->settings->settings['payment_payvify_url'], 'default URL');
	eq('', $env->settings->settings['payment_payvify_rail'], 'customer chooses by default');
	eq('1', $env->settings->settings['payment_payvify_order_status_id'], 'Pending');
	eq('2', $env->settings->settings['payment_payvify_paid_status_id'], 'Processing');
	ok(Gateway::isValidToken($env->settings->settings['payment_payvify_cron_token']), 'check token');
	eq('extension/payvify/payment/payvify.cron', $env->cron->crons['payvify']['action'] ?? null, 'hourly check registered');
	eq('hour', $env->cron->crons['payvify']['cycle'], 'hourly');

	$env->settings->settings['payment_payvify_title'] = 'Custom';
	$env->admin()->install();
	eq('Custom', $env->settings->settings['payment_payvify_title'], 'a second install keeps existing settings');

	$env->admin()->uninstall();
	eq([], $env->cron->crons, 'hourly check removed');
	ok($env->registry->get('model_extension_payvify_payment_payvify')->tableExists(), 'table kept');

	$env->user->allowed = false;
	$env->admin()->install();
	eq([], $env->cron->crons, 'no permission, nothing installed');
});

test('admin: settings page never prints a secret; notices for currencies and HTTPS', function (): void {
	$env = admin_env();
	$env->settings->settings = ['payment_payvify_status' => '1', 'payment_payvify_api_key' => API_KEY, 'payment_payvify_webhook_secret' => SECRET, 'payment_payvify_cron_token' => CRON_TOKEN, 'payment_payvify_url' => 'https://payvify.io'];
	$env->currencyModel->currencies = ['USD' => ['value' => '1.0', 'status' => '1'], 'GBP' => ['value' => '0.79', 'status' => '1'], 'EUR' => ['value' => '0.92', 'status' => '1']];

	$env->admin()->index();

	ok(strpos($env->response->output, API_KEY) === false, 'API key not in the page');
	ok(strpos($env->response->output, SECRET) === false, 'webhook secret not in the page');
	ok(str_contains($env->response->output, 'ends in cdef'), 'key hint');
	ok(str_contains($env->response->output, 'route=extension/payvify/payment/payvify.callback'), 'webhook URL shown');
	ok(str_contains($env->response->output, 'payvify.cron&amp;token=' . CRON_TOKEN), 'check URL shown');
	ok(str_contains($env->response->output, 'Orders in GBP are converted to USD'), 'conversion notice');
	ok(str_contains($env->response->output, 'The hourly check is not registered'), 'cron status');

	$env->currencyModel->currencies = ['GBP' => ['value' => '1.0', 'status' => '1']];
	$env->admin()->index();
	ok(str_contains($env->response->output, 'hidden for orders in GBP'), 'no USD rate notice');
});

test('admin: order tab lists the invoices, escaped, with a check button', function (): void {
	$env = admin_env();
	$env->settings->settings = ['payment_payvify_cron_token' => CRON_TOKEN];
	$env->db->pdo->exec("INSERT INTO `oc_payvify_order` (`order_id`, `invoice_id`, `payment_url`, `amount`, `amount_currency`, `order_amount`, `order_currency`, `rate`, `status`, `tx_hash`, `paid_network`, `paid_currency`, `pay_amount`, `created_at`, `expires_at`) VALUES (9, 'inv_0123456789abcdef0123', 'https://payvify.io/pay/inv_0123456789abcdef0123', '100.00', 'USD', '79.0000', 'GBP', '1.265822784810', 'paid', '0x" . str_repeat('ab', 32) . "', 'base', 'USDC', '100.00', 1796032800, 1796034600)");
	$env->db->pdo->exec("INSERT INTO `oc_payvify_order` (`order_id`, `invoice_id`, `payment_url`, `amount`, `amount_currency`, `status`, `tx_hash`, `created_at`, `expires_at`) VALUES (9, 'inv_<b>bad</b>', 'javascript:alert(1)', '1.00', 'USD', 'pending', '<script>', 1796032800, 1796034600)");
	$env->request->get = ['order_id' => '9'];

	$html = $env->admin()->order();

	ok(str_contains($html, 'basescan.org/tx/0x' . str_repeat('ab', 32)), 'explorer link');
	ok(str_contains($html, '100.00 USD (79.00 GBP at 1 GBP = 1.26582278481 USD)'), 'conversion shown');
	ok(!str_contains($html, '<b>bad</b>') && !str_contains($html, 'javascript:alert') && !str_contains($html, '<script>'), 'escaped');
	ok(str_contains($html, 'payvify.cron&amp;token=' . CRON_TOKEN . '&amp;order_id=9'), 'check button URL');

	$env->request->get = ['order_id' => '10'];
	$html = $env->admin()->order();
	ok(str_contains($html, '"invoices":[]'), 'no invoices for another order');

	$env->user->allowed = false;
	eq('', $env->admin()->order(), 'no tab without access');
});
