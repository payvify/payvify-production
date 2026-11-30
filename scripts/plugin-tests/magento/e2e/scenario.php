<?php
/**
 * The e2e scenario (run by ../run.mjs --e2e inside the pv-mg-php container):
 * the module creates real HTTP invoices on the mock Payvify API, the mock
 * "pays" them and sends signed webhooks to router.php, and the orders are
 * checked in the shared fake database. Covers: invoice shape, reuse, paid
 * webhook, duplicate webhook, tampered webhooks (signature, stale timestamp,
 * invoice id, amount), expiry and retry, polling with a blocked webhook, EUR,
 * a converted GBP order, a single coin, a large request body, Test connection.
 */

declare(strict_types=1);

require __DIR__ . '/../unit/bootstrap.php';
require __DIR__ . '/../unit/harness.php';

use Magento\Framework\FlagManager;
use Payvify\Payment\Model\InvoiceRecords;

$mock = rtrim((string) getenv('PAYVIFY_E2E_MOCK'), '/');
$receiver = (string) getenv('PAYVIFY_E2E_RECEIVER');
$key = (string) getenv('PAYVIFY_E2E_KEY');
$secret = (string) getenv('PAYVIFY_E2E_SECRET');

FakeDb::$file = '/tmp/payvify-e2e-db.json';
foreach ([FakeDb::$file, '/tmp/payvify-e2e.log'] as $stale) {
    if (is_file($stale)) {
        unlink($stale);
    }
}

/**
 * @param array<string, mixed>|null $body
 * @return array<string, mixed>|array<int, mixed>
 */
function mockCall(string $method, string $path, ?array $body = null): array
{
    global $mock;
    $ch = curl_init($mock . $path);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 20);
    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body ?? new stdClass()));
        curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
    }
    $raw = curl_exec($ch);
    curl_close($ch);
    $data = json_decode((string) $raw, true);
    if (!is_array($data)) {
        throw new RuntimeException('mock ' . $path . ' answered ' . var_export($raw, true));
    }

    return $data;
}

function kit(array $settings = []): TestKit
{
    global $receiver, $key, $secret, $mock;
    FakeDb::load();

    return new TestKit(array_merge(['api_key' => $key, 'webhook_secret' => $secret, 'api_base' => $mock, 'debug' => '1'], $settings), $receiver, false);
}

/**
 * @param array<string, mixed> $fields
 */
function newOrder(int $id, array $fields = []): int
{
    FakeDb::load();

    return FakeDb::insertOrder(array_merge(['entity_id' => $id, 'increment_id' => sprintf('%09d', $id)], $fields), 'payvify', ['method_title' => 'Pay with crypto']);
}

function startPayment(int $orderId, array $settings = []): string
{
    $kit = kit($settings);

    return $kit->creator()->paymentUrlFor($kit->orderLock()->load($orderId));
}

function invoiceOf(int $orderId): array
{
    FakeDb::load();
    $records = (new InvoiceRecords())->decode(FakeDb::row($orderId)['payment']['additional_information'][InvoiceRecords::INFO_KEY] ?? '');
    $latest = (new InvoiceRecords())->latest($records);
    if ($latest === null) {
        throw new RuntimeException('order ' . $orderId . ' has no invoice');
    }

    return $latest;
}

function mockInvoice(string $invoiceId): array
{
    foreach (mockCall('GET', '/__mock/invoices') as $invoice) {
        if (($invoice['id'] ?? '') === $invoiceId) {
            return $invoice;
        }
    }
    throw new RuntimeException('the mock has no invoice ' . $invoiceId);
}

function row(int $orderId): array
{
    FakeDb::load();

    return FakeDb::row($orderId);
}

function notes(int $orderId): string
{
    return implode("\n", array_column(row($orderId)['histories'], 'comment'));
}

mockCall('POST', '/__mock/reset');

test('receiver is up and the mock knows the key', function () use ($key, $mock): void {
    $kit = kit();
    eq('valid', $kit->client()->testConnection($mock, $key)['result'], 'Test connection: 400 means the key works');
    eq('invalid_key', $kit->client()->testConnection($mock, 'pvf_live_' . str_repeat('0', 48))['result'], 'another key is refused');
});

test('USD order: invoice shape, reuse, paid webhook, duplicate webhook', function () use ($receiver, $mock): void {
    $id = newOrder(1);
    $url = startPayment($id);
    has($url, $mock . '/pay/inv_', 'payment page');
    $record = invoiceOf($id);
    $invoice = mockInvoice((string) $record['id']);
    eq([25.0, 'USD', 25.0, '000000001', true], [(float) $invoice['base_amount'], $invoice['amount_currency'], (float) $invoice['requested_amount'], $invoice['order_id'], $invoice['customer_rail']], 'amount, currency, order id, customer choice');
    eq($receiver . 'payvify/webhook', $invoice['callback_url'], 'callback_url');
    has((string) $invoice['success_url'], $receiver . 'payvify/return?order=000000001&token=', 'success_url');
    eq('Order #000000001 at Luma Shop', $invoice['description'], 'description');
    eq(['platform' => 'magento', 'platform_version' => '2.4.8', 'plugin_version' => '1.0.0', 'order_ref' => '000000001', 'store_url' => $receiver], $invoice['metadata'], 'metadata');
    eq($url, startPayment($id), 'open invoice reused');
    eq(1, count(mockCall('GET', '/__mock/invoices')), 'one invoice in the mock');

    $paid = mockCall('POST', '/__mock/pay', ['invoice_id' => $record['id']]);
    eq([200, '{"result":"paid"}'], [$paid['delivery']['http_status'], $paid['delivery']['response_body']], 'webhook delivered and accepted');
    $row = row($id);
    eq(['processing', 1, 1], [$row['state'], count($row['invoices']), count($row['transactions'])], 'paid once');
    eq($paid['invoice']['tx_hash'], $row['transactions'][0]['txn_id'], 'transaction id is the tx hash');
    has(notes($id), 'Payvify payment confirmed: 25.00 USDC on Base. Transaction: ' . $paid['invoice']['tx_hash'], 'note');

    $again = mockCall('POST', '/__mock/webhook', ['invoice_id' => $record['id']]);
    eq([200, '{"result":"already_paid"}'], [$again['http_status'], $again['response_body']], 'duplicate webhook is a no-op');
    eq(1, count(row($id)['invoices']), 'still one invoice');
});

test('tampered webhooks are refused or only noted', function (): void {
    $id = newOrder(2);
    startPayment($id);
    $invoiceId = (string) invoiceOf($id)['id'];
    $cases = [
        'signature' => [401, 'Invalid signature.'],
        'stale_timestamp' => [400, 'Stale timestamp'],
        'invoice_id' => [400, 'invoice_id does not match'],
    ];
    foreach ($cases as $tamper => [$status, $text]) {
        $delivery = mockCall('POST', '/__mock/webhook', ['invoice_id' => $invoiceId, 'status' => 'paid', 'tamper' => $tamper]);
        eq($status, $delivery['http_status'], $tamper . ' status');
        has((string) $delivery['response_body'], $text, $tamper . ' message');
    }
    $amount = mockCall('POST', '/__mock/webhook', ['invoice_id' => $invoiceId, 'status' => 'paid', 'tamper' => 'amount']);
    eq([200, '{"result":"amount_mismatch"}'], [$amount['http_status'], $amount['response_body']], 'amount tampered: 200, note only');
    eq(['pending_payment', 0], [row($id)['state'], count(row($id)['invoices'])], 'order not paid');
    has(notes($id), 'does not match this order, so the order was not changed.', 'review note');
});

test('expired invoice: note, then a retry creates a new invoice', function (): void {
    $id = newOrder(3);
    $first = startPayment($id);
    $invoiceId = (string) invoiceOf($id)['id'];
    $expired = mockCall('POST', '/__mock/expire', ['invoice_id' => $invoiceId, 'deliver' => true]);
    eq([200, '{"result":"expired"}'], [$expired['delivery']['http_status'], $expired['delivery']['response_body']], 'expired webhook');
    eq('pending_payment', row($id)['state'], 'order still waiting');
    has(notes($id), 'Payvify invoice expired without payment', 'note');
    $second = startPayment($id);
    ok($second !== $first, 'new payment page');
    eq(2, count(array_filter(mockCall('GET', '/__mock/invoices'), static function (array $i): bool {
        return $i['order_id'] === '000000003';
    })), 'two invoices for the order');
});

test('blocked webhook: the cron status check marks the order paid', function (): void {
    $id = newOrder(4);
    startPayment($id);
    $invoiceId = (string) invoiceOf($id)['id'];
    mockCall('POST', '/__mock/pay', ['invoice_id' => $invoiceId, 'deliver' => false, 'network' => 'tron', 'currency' => 'USDT']);
    eq('pending_payment', row($id)['state'], 'nothing delivered yet');
    $kit = kit();
    FlagManager::$flags = [];
    (new \Payvify\Payment\Cron\PollPending($kit->finder(), $kit->updater(), new FlagManager(), $kit->logger()))->execute();
    eq('processing', row($id)['state'], 'paid by the status check');
    has(notes($id), 'Payvify payment confirmed: 25.00 USDT on TRON.', 'note');
});

test('EUR order, converted GBP order and a single coin', function (): void {
    $eur = newOrder(5, ['order_currency_code' => 'EUR', 'grand_total' => '19.9900', 'base_currency_code' => 'USD', 'base_grand_total' => '21.5900']);
    startPayment($eur);
    $invoice = mockInvoice((string) invoiceOf($eur)['id']);
    eq(['EUR', 19.99], [$invoice['amount_currency'], (float) $invoice['requested_amount']], 'EUR sent as EUR');
    $paid = mockCall('POST', '/__mock/pay', ['invoice_id' => $invoice['id'], 'network' => 'base', 'currency' => 'EURC']);
    eq('{"result":"paid"}', $paid['delivery']['response_body'], 'EUR paid');
    eq('processing', row($eur)['state'], 'EUR order paid');

    $gbp = newOrder(6, ['order_currency_code' => 'GBP', 'grand_total' => '10.0000', 'base_currency_code' => 'GBP', 'base_grand_total' => '10.0000']);
    \Magento\Directory\Model\Currency::$rates = ['GBP' => ['USD' => 1.27]];
    $kit = kit();
    \Magento\Directory\Model\Currency::$rates = ['GBP' => ['USD' => 1.27]];
    $kit->creator()->paymentUrlFor($kit->orderLock()->load($gbp));
    $record = invoiceOf($gbp);
    $invoice = mockInvoice((string) $record['id']);
    eq([12.7, 'USD', 'converted', '1.27'], [(float) $invoice['base_amount'], $invoice['amount_currency'], $record['source'], $record['rate']], 'converted with the Magento rate');
    $paid = mockCall('POST', '/__mock/pay', ['invoice_id' => $invoice['id']]);
    eq('{"result":"paid"}', $paid['delivery']['response_body'], 'converted order paid (amount checked with the stored rate)');

    $single = newOrder(7);
    startPayment($single, ['coins' => 'solana:USDC']);
    $invoice = mockInvoice((string) invoiceOf($single)['id']);
    eq([false, 'solana', 'USDC'], [$invoice['customer_rail'], $invoice['network'], $invoice['currency']], 'one coin sent');
    mockCall('POST', '/__mock/pay', ['invoice_id' => $invoice['id']]);
    has(notes($single), 'USDC on Solana', 'paid on Solana');
});

test('a request body over 1 KB is read correctly (no 100 Continue)', function () use ($key, $mock): void {
    $kit = kit();
    $response = $kit->client()->createInvoice($mock, $key, [
        'amount' => 1.5,
        'amount_currency' => 'USD',
        'order_id' => 'large-body',
        'metadata' => ['padding' => str_repeat('a', 2500)],
    ]);
    eq(201, $response['status'], 'status line parsed');
    ok(is_array($response['body']) && isset($response['body']['invoice_id']), 'body parsed');
});

test('every delivery the mock made got the expected answer', function (): void {
    $deliveries = mockCall('GET', '/__mock/deliveries');
    ok(count($deliveries) >= 10, count($deliveries) . ' deliveries');
    foreach ($deliveries as $delivery) {
        ok(in_array($delivery['http_status'], [200, 400, 401], true), $delivery['tamper'] . ' ' . $delivery['event'] . ' answered ' . $delivery['http_status']);
        lacks((string) $delivery['response_body'], 'whsec_', 'no secret in answers');
    }
});

exit(TestRun::run());
