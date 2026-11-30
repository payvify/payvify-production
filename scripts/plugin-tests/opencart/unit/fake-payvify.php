<?php
// A fake Payvify API for the unit harness, run with PHP's built-in server:
//   PAYVIFY_FAKE_DIR=/tmp/x php -S 127.0.0.1:8099 fake-payvify.php
// State lives in files in PAYVIFY_FAKE_DIR so the tests can change it:
//   config.json            {"key": "...", "suspended_key": "...", "create_status": 201,
//                           "create_answer": {"status": 200, "body": {...}} (optional, answered as is)}
//   invoices/<id>.json     the invoice as GET returns it (tests edit it to pay or expire)
//   invoices/<id>.request  what the create request asked for (see below)
//   requests.jsonl         every request received (method, path, headers, body)
//
// Like the real API, a create request that repeats the whole earlier request for
// the same order_id while that invoice is open (pending, not expired) gets the
// same invoice back with HTTP 200 instead of a new one with 201.
$dir = getenv('PAYVIFY_FAKE_DIR') ?: sys_get_temp_dir() . '/payvify-fake';
@mkdir($dir . '/invoices', 0777, true);

$config = is_file($dir . '/config.json') ? json_decode((string)file_get_contents($dir . '/config.json'), true) : [];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$raw = (string)file_get_contents('php://input');
$key = $_SERVER['HTTP_X_PAYVIFY_KEY'] ?? '';

file_put_contents($dir . '/requests.jsonl', json_encode([
	'method'     => $method,
	'path'       => $path,
	'user_agent' => $_SERVER['HTTP_USER_AGENT'] ?? '',
	'has_key'    => $key !== '',
	'body'       => $raw
]) . "\n", FILE_APPEND);

function answer(int $status, array $body): void {
	http_response_code($status);
	header('Content-Type: application/json');
	echo json_encode($body);
}

if ($method === 'POST' && $path === '/api/v1/invoices') {
	if (!str_starts_with($key, 'pvf_live_') || ($key !== ($config['key'] ?? '') && $key !== ($config['suspended_key'] ?? ''))) {
		answer(401, ['error' => 'Invalid API key.']);
		return true;
	}

	if ($key === ($config['suspended_key'] ?? null)) {
		answer(403, ['error' => 'Account suspended.']);
		return true;
	}

	$body = json_decode($raw, true);

	if (!is_array($body) || !isset($body['amount']) || !is_string($body['order_id'] ?? null)) {
		answer(400, ['error' => 'Validation failed', 'issues' => ['amount' => ['Expected number'], 'order_id' => ['Expected string']]]);
		return true;
	}

	$forced = (int)($config['create_status'] ?? 201);

	if ($forced !== 201) {
		answer($forced, ['error' => 'Forced failure for the test', 'code' => 'CHECKOUT_PAUSED']);
		return true;
	}

	if (is_array($config['create_answer'] ?? null)) {
		answer((int)$config['create_answer']['status'], (array)$config['create_answer']['body']);
		return true;
	}

	// Everything but order_id, objects with sorted keys: equal fingerprints ask for the same invoice.
	$sorted = static function ($value) use (&$sorted) {
		if (is_array($value)) {
			ksort($value);
			return array_map($sorted, $value);
		}

		return $value;
	};
	$fields = $body;
	unset($fields['order_id']);
	$fingerprint = json_encode($sorted($fields));

	foreach (glob($dir . '/invoices/*.request') ?: [] as $file) {
		$invoiceFile = substr($file, 0, -8) . '.json';

		if (!is_file($invoiceFile)) {
			continue;
		}

		$known = json_decode((string)file_get_contents($file), true);
		$invoice = json_decode((string)file_get_contents($invoiceFile), true);

		if (!is_array($known) || !is_array($invoice) || $known['order_id'] !== $body['order_id'] || $known['fingerprint'] !== $fingerprint) {
			continue;
		}

		if ($invoice['status'] !== 'pending' || strtotime($invoice['expires_at']) <= time()) {
			continue;
		}

		answer(200, [
			'invoice_id'   => $invoice['invoice_id'],
			'order_id'     => $invoice['order_id'],
			'status'       => 'pending',
			'payment_url'  => 'https://pay.example.test/pay/' . $invoice['invoice_id'],
			'expires_at'   => $invoice['expires_at'],
			'created_at'   => $invoice['created_at'],
			'checkout_mode' => isset($body['network'], $body['currency']) ? 'fixed' : 'customer_selects_rail'
		]);

		return true;
	}

	$id = 'inv_' . bin2hex(random_bytes(10));
	$currency = $body['amount_currency'] ?? 'USD';
	$requested = round((float)$body['amount'], 2);
	$invoice = [
		'invoice_id'       => $id,
		'order_id'         => $body['order_id'],
		'status'           => 'pending',
		'base_amount'      => $currency === 'EUR' ? round($requested * 1.08, 2) : $requested,
		'amount_currency'  => $currency,
		'requested_amount' => $requested,
		'network'          => $body['network'] ?? null,
		'currency'         => $body['currency'] ?? null,
		'pay_amount'       => null,
		'tx_hash'          => null,
		'expires_at'       => gmdate('Y-m-d\TH:i:s.000\Z', time() + 1800),
		'created_at'       => gmdate('Y-m-d\TH:i:s.000\Z')
	];

	file_put_contents($dir . '/invoices/' . $id . '.json', json_encode($invoice));
	file_put_contents($dir . '/invoices/' . $id . '.request', json_encode(['order_id' => $body['order_id'], 'fingerprint' => $fingerprint]));

	answer(201, [
		'invoice_id'   => $id,
		'order_id'     => $body['order_id'],
		'status'       => 'pending',
		'payment_url'  => 'https://pay.example.test/pay/' . $id,
		'expires_at'   => $invoice['expires_at'],
		'created_at'   => $invoice['created_at'],
		'checkout_mode' => isset($body['network'], $body['currency']) ? 'fixed' : 'customer_selects_rail'
	]);

	return true;
}

if ($method === 'GET' && preg_match('~^/api/v1/invoices/(inv_[A-Za-z0-9]+)$~', $path, $match)) {
	$file = $dir . '/invoices/' . $match[1] . '.json';

	if (!is_file($file)) {
		answer(404, ['error' => 'Invoice not found.']);
		return true;
	}

	answer(200, json_decode((string)file_get_contents($file), true));

	return true;
}

answer(404, ['error' => 'not found']);

return true;
