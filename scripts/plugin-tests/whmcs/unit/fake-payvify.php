<?php
// A fake Payvify API for the WHMCS unit harness, run with PHP's built-in server:
//   PAYVIFY_FAKE_DIR=/tmp/x php -S 127.0.0.1:18405 fake-payvify.php
// State lives in files under PAYVIFY_FAKE_DIR so the harness can read and
// change it: config.json, invoices/<id>.json, requests.jsonl.
//
// Routes: POST /api/v1/invoices (X-Payvify-Key), GET /api/v1/invoices/{id},
// GET /pay/{id}, GET /redirect-me (answers 302, to prove redirects are not followed).
//
// Like the real API, a create request that repeats the whole earlier request for
// the same order_id while that invoice is open (pending, not expired) gets the same
// invoice back with HTTP 200 instead of a new one with 201. config.json
// "create_answer": {"status": 200, "body": {...}} answers that instead (other shops).

$dir = rtrim((string) getenv('PAYVIFY_FAKE_DIR'), '/');
$config = json_decode((string) @file_get_contents($dir . '/config.json'), true) ?: [];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$raw = (string) file_get_contents('php://input');

function fake_send(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($body);
}

$record = [
    'method' => $method,
    'path' => $path,
    'key' => $_SERVER['HTTP_X_PAYVIFY_KEY'] ?? null,
    'user_agent' => $_SERVER['HTTP_USER_AGENT'] ?? null,
    'content_type' => $_SERVER['CONTENT_TYPE'] ?? ($_SERVER['HTTP_CONTENT_TYPE'] ?? null),
    'body' => $raw === '' ? null : json_decode($raw, true),
    'raw' => $raw,
];
file_put_contents($dir . '/requests.jsonl', json_encode($record) . "\n", FILE_APPEND | LOCK_EX);

if (!empty($config['delay_ms'])) {
    usleep((int) $config['delay_ms'] * 1000);
}

if ($method === 'POST' && $path === '/api/v1/invoices') {
    $key = (string) ($_SERVER['HTTP_X_PAYVIFY_KEY'] ?? '');
    if ($key !== '' && $key === ($config['suspended_key'] ?? '')) {
        fake_send(403, ['error' => 'This account is suspended.']);
        return true;
    }
    if (strpos($key, 'pvf_live_') !== 0 || $key !== ($config['key'] ?? '')) {
        fake_send(401, ['error' => 'Invalid API key.']);
        return true;
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        fake_send(400, ['error' => 'Invalid JSON payload.']);
        return true;
    }
    $issues = [];
    if (!isset($body['amount']) || !(is_int($body['amount']) || is_float($body['amount']))) {
        $issues['amount'] = ['Expected number'];
    }
    if (!isset($body['order_id']) || !is_string($body['order_id']) || $body['order_id'] === '') {
        $issues['order_id'] = ['Expected string'];
    }
    if (isset($body['amount_currency']) && !in_array($body['amount_currency'], ['USD', 'EUR'], true)) {
        $issues['amount_currency'] = ['Invalid option'];
    }
    if ($issues) {
        fake_send(400, ['error' => 'Validation failed', 'issues' => $issues]);
        return true;
    }
    $status = (int) ($config['create_status'] ?? 201);
    if ($status >= 300) {
        fake_send($status, ['error' => (string) ($config['create_error'] ?? 'Something went wrong.')]);
        return true;
    }
    if (is_array($config['create_answer'] ?? null)) {
        fake_send((int) $config['create_answer']['status'], (array) $config['create_answer']['body']);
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
        $known = json_decode((string) file_get_contents($file), true);
        $open = json_decode((string) file_get_contents($invoiceFile), true);
        if (!is_array($known) || !is_array($open) || $known['order_id'] !== $body['order_id'] || $known['fingerprint'] !== $fingerprint) {
            continue;
        }
        if ($open['status'] !== 'pending' || strtotime($open['expires_at']) <= time()) {
            continue;
        }
        fake_send(200, [
            'invoice_id' => $open['invoice_id'],
            'order_id' => $open['order_id'],
            'status' => 'pending',
            'payment_url' => (string) ($config['payment_url_base'] ?? 'https://pay.example.test/pay/') . $open['invoice_id'],
            'expires_at' => $open['expires_at'],
            'created_at' => $open['created_at'],
            'checkout_mode' => isset($body['network'], $body['currency']) ? 'fixed' : 'customer_selects_rail',
        ]);
        return true;
    }
    $id = 'inv_' . bin2hex(random_bytes(10));
    $requested = round((float) $body['amount'], 2);
    $currency = $body['amount_currency'] ?? 'USD';
    $invoice = [
        'invoice_id' => $id,
        'order_id' => $body['order_id'],
        'status' => 'pending',
        'base_amount' => $currency === 'EUR' ? round($requested * 1.08, 2) : $requested,
        'amount_currency' => $currency,
        'requested_amount' => $requested,
        'network' => $body['network'] ?? null,
        'currency' => $body['currency'] ?? null,
        'pay_amount' => null,
        'tx_hash' => null,
        'paid_at' => null,
        'expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', time() + 60 * (int) ($config['expiry_minutes'] ?? 30)),
        'created_at' => gmdate('Y-m-d\TH:i:s.000\Z'),
    ];
    @mkdir($dir . '/invoices', 0777, true);
    file_put_contents($dir . '/invoices/' . $id . '.json', json_encode($invoice));
    file_put_contents($dir . '/invoices/' . $id . '.request', json_encode(['order_id' => $body['order_id'], 'fingerprint' => $fingerprint]));
    $answer = [
        'invoice_id' => $id,
        'order_id' => $body['order_id'],
        'status' => 'pending',
        'payment_url' => (string) ($config['payment_url_base'] ?? 'https://pay.example.test/pay/') . $id,
        'expires_at' => $invoice['expires_at'],
        'created_at' => $invoice['created_at'],
        'checkout_mode' => isset($body['network'], $body['currency']) ? 'fixed' : 'customer_selects_rail',
    ];
    foreach ((array) ($config['create_drop'] ?? []) as $field) {
        unset($answer[$field]);
    }
    fake_send($status, $answer);
    return true;
}

if ($method === 'GET' && preg_match('#^/api/v1/invoices/([^/]+)$#', $path, $m)) {
    $file = $dir . '/invoices/' . basename($m[1]) . '.json';
    if (!is_file($file)) {
        fake_send(404, ['error' => 'Invoice not found.']);
        return true;
    }
    $invoice = json_decode((string) file_get_contents($file), true);
    if (!empty($config['get_redirect'])) {
        http_response_code(302);
        header('Location: /api/v1/invoices/' . $m[1] . '?again=1');
        return true;
    }
    fake_send(200, $invoice);
    return true;
}

if ($method === 'GET' && strpos($path, '/pay/') === 0) {
    header('Content-Type: text/html');
    echo '<!doctype html><title>Fake checkout</title><h1>Fake checkout</h1>';
    return true;
}

fake_send(404, ['error' => 'not found']);
return true;
