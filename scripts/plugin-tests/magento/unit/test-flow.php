<?php
/**
 * The module's real classes wired over the stubs: settings, invoice creation and
 * reuse, the webhook (signature, timestamp, invoice, amount, exactly-once), the
 * status check, cron, the storefront controllers, the availability observer, the
 * admin notice, the admin Test connection, the backend models, the initialize
 * command and the blocks.
 */

declare(strict_types=1);

use Magento\Checkout\Model\Session as CheckoutSession;
use Magento\Directory\Model\Currency;
use Magento\Framework\App\Request\Http as HttpRequest;
use Magento\Framework\Controller\Result\JsonFactory;
use Magento\Framework\Controller\Result\RedirectFactory;
use Magento\Framework\DataObject;
use Magento\Framework\Exception\LocalizedException;
use Magento\Framework\FlagManager;
use Magento\Framework\HTTP\Client\Curl;
use Magento\Framework\HTTP\Client\CurlFactory;
use Magento\Sales\Model\Order\Email\Sender\InvoiceSender;
use Magento\Sales\Model\Order\Email\Sender\OrderSender;
use Payvify\Payment\Model\InvoiceCreator;
use Payvify\Payment\Model\InvoiceRecords;
use Payvify\Payment\Model\SettingsValidator;

const INV = 'inv_0123456789abcdef0123';

function rowOf(int $orderId): array
{
    return FakeDb::row($orderId);
}

/**
 * @return string[]
 */
function notesOf(int $orderId): array
{
    return array_map('strval', array_column(rowOf($orderId)['histories'], 'comment'));
}

function lastNote(int $orderId): string
{
    $notes = notesOf($orderId);

    return $notes ? (string) end($notes) : '';
}

/**
 * @return array<string, array<string, mixed>>
 */
function recordsOf(int $orderId): array
{
    return (new InvoiceRecords())->decode(rowOf($orderId)['payment']['additional_information'][InvoiceRecords::INFO_KEY] ?? '');
}

/**
 * @param array<string, mixed> $fields
 */
function setRecord(int $orderId, string $invoiceId, array $fields): void
{
    $records = new InvoiceRecords();
    $info = FakeDb::$orders[$orderId]['payment']['additional_information'];
    $info[InvoiceRecords::INFO_KEY] = $records->encode($records->put($records->decode($info[InvoiceRecords::INFO_KEY] ?? ''), $invoiceId, $fields));
    FakeDb::$orders[$orderId]['payment']['additional_information'] = $info;
}

/**
 * @param array<string, mixed> $body
 */
function answer(int $status, array $body): callable
{
    return static function () use ($status, $body): array {
        return [$status, (string) json_encode($body)];
    };
}

/**
 * A GET answer like Payvify's status endpoint, for whatever invoice was asked for.
 *
 * @param array<string, mixed> $overrides
 */
function statusAnswer(array $overrides = []): callable
{
    return static function (string $method, string $uri) use ($overrides): array {
        $invoiceId = (string) substr($uri, strrpos($uri, '/') + 1);
        $body = array_merge([
            'invoice_id' => $invoiceId,
            'order_id' => '000000001',
            'status' => 'paid',
            'checkout_mode' => 'customer_selects_rail',
            'rail_selected' => true,
            'base_amount' => 25.0,
            'amount_currency' => 'USD',
            'requested_amount' => 25.0,
            'pay_amount' => '25.00',
            'currency' => 'USDC',
            'network' => 'solana',
            'tx_hash' => '5' . str_repeat('K', 86),
            'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 900) . '.000Z',
            'paid_at' => gmdate('Y-m-d\TH:i:s') . '.000Z',
        ], $overrides);

        return [200, (string) json_encode($body)];
    };
}

function created(string $invoiceId, string $paymentUrl = ''): callable
{
    return answer(201, [
        'invoice_id' => $invoiceId,
        'order_id' => '000000001',
        'status' => 'pending',
        'payment_url' => $paymentUrl !== '' ? $paymentUrl : 'https://payvify.io/pay/' . $invoiceId,
        'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1800) . '.000Z',
        'checkout_mode' => 'customer_selects_rail',
        'payment_instructions' => null,
    ]);
}

function webhookController(TestKit $kit, string $body, ?string $signature): \Magento\Framework\Controller\Result\Json
{
    $request = new HttpRequest();
    $request->content = $body;
    if ($signature !== null) {
        $request->headers['X-Payvify-Signature'] = $signature;
    }
    $controller = new \Payvify\Payment\Controller\Webhook\Index($request, new JsonFactory(), $kit->processor(), $kit->logger());

    return $controller->execute();
}

/**
 * @param array<string, mixed> $params
 */
function redirectController(TestKit $kit, CheckoutSession $session, StubMessages $messages, array $params = []): \Payvify\Payment\Controller\Redirect\Index
{
    $request = new HttpRequest();
    $request->params = $params;

    return new \Payvify\Payment\Controller\Redirect\Index(
        $request,
        new RedirectFactory(),
        $session,
        $messages,
        $kit->creator(),
        $kit->updater(),
        $kit->finder(),
        $kit->orderLock(),
        $kit->tokens(),
        new StubOrderManagement(),
        new \Magento\Sales\Model\ResourceModel\Order(),
        $kit->config(),
        $kit->logger()
    );
}

/**
 * @param array<string, mixed> $params
 */
function returnController(TestKit $kit, CheckoutSession $session, StubMessages $messages, array $params = []): \Payvify\Payment\Controller\Return\Index
{
    $request = new HttpRequest();
    $request->params = $params;

    return new \Payvify\Payment\Controller\Return\Index(
        $request,
        new RedirectFactory(),
        $session,
        $messages,
        $kit->updater(),
        $kit->finder(),
        $kit->orderLock(),
        $kit->tokens(),
        new InvoiceRecords(),
        $kit->config(),
        $kit->logger()
    );
}

function sessionFor(int $orderId): CheckoutSession
{
    return new CheckoutSession(['last_order_id' => $orderId, 'last_success_quote_id' => 100 + $orderId, 'last_quote_id' => 100 + $orderId]);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

test('settings: encrypted key and secret are read; malformed values are ignored', function (): void {
    $kit = new TestKit();
    $config = $kit->config();
    eq(TestKit::API_KEY, $config->getApiKey(1), 'decrypted key');
    eq(TestKit::SECRET, $config->getWebhookSecret(1), 'decrypted secret');
    ok($config->isReady(1), 'ready');
    eq('https://shop.example/payvify/webhook', $config->getWebhookUrl(1), 'webhook address');
    eq('https://shop.example/payvify/redirect?order=1', $config->getRedirectUrl(1, ['order' => '1']), 'redirect address');
    $kit->set(['api_key' => 'pvf_live_short']);
    eq('', $kit->config()->getApiKey(1), 'malformed key');
    ok(!$kit->config()->isReady(1), 'not ready without a key');
    $kit->set(['api_key' => TestKit::API_KEY]);
    eq(TestKit::API_KEY, $kit->config()->getApiKey(1), 'plain text key (config.xml decryption applied)');
    $kit->set(['api_base' => 'http://payvify.io']);
    eq('', $kit->config()->getApiBase(1), 'plain http refused');
    $kit->set(['api_base' => '']);
    eq('https://payvify.io', $kit->config()->getApiBase(1), 'empty means https://payvify.io');
    $kit->set(['coins' => 'nonsense']);
    eq('customer_choice', $kit->config()->getCoins(1), 'unknown coins value');
    $kit->set(['title' => '<b>Crypto</b>', 'description' => '']);
    eq('Crypto', $kit->config()->getTitle(1), 'title cleaned');
    eq(SettingsValidator::DEFAULT_DESCRIPTION, $kit->config()->getDescription(1), 'default description');
});

test('settings: the webhook secrets of every store view, the current one first', function (): void {
    $kit = new TestKit();
    $kit->addSecondStore();
    $secrets = $kit->config()->getWebhookSecrets(2);
    eq([TestKit::SECRET_STORE_2, TestKit::SECRET], array_keys($secrets), 'store view 2 first');
    eq([2], $secrets[TestKit::SECRET_STORE_2], 'store ids');
    $kit->addSecondStore(TestKit::SECRET);
    eq([TestKit::SECRET => [1, 2]], $kit->config()->getWebhookSecrets(1), 'one secret shared by two store views');
});

// ---------------------------------------------------------------------------
// Creating the invoice
// ---------------------------------------------------------------------------

test('invoice request: amount, currency, order id, description, addresses and metadata', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    $order = $kit->orderLock()->load($id);
    $amount = $kit->amounts()->forOrder($order);
    $payload = $kit->creator()->buildPayload($order, $amount);
    eq(25.0, $payload['amount'], 'amount is a JSON number');
    eq('USD', $payload['amount_currency'], 'currency');
    eq('000000001', $payload['order_id'], 'order id as a string');
    eq('Order #000000001 at Luma Shop', $payload['description'], 'description');
    eq('https://shop.example/payvify/webhook', $payload['callback_url'], 'callback_url');
    has($payload['success_url'], 'https://shop.example/payvify/return?order=000000001&token=', 'success_url');
    eq(['platform', 'platform_version', 'plugin_version', 'order_ref', 'store_url'], array_keys($payload['metadata']), 'metadata keys');
    eq(['magento', '2.4.8', '1.0.0', '000000001', 'https://shop.example/'], array_values($payload['metadata']), 'metadata values');
    ok(!array_key_exists('network', $payload) && !array_key_exists('currency', $payload), 'customer choice sends no network or currency');
    has((string) json_encode($payload), '"amount":25,', 'a JSON number, not a string');
    $kit->set(['coins' => 'tron:USDT']);
    $payload = $kit->creator()->buildPayload($order, $amount);
    eq(['tron', 'USDT'], [$payload['network'], $payload['currency']], 'one pair: network and currency sent');
    $long = $kit->orderLock()->load($kit->order(['entity_id' => 2]));
    $kit->stores->stores[1]->setData('frontend_name', str_repeat('x', 400));
    eq(240, mb_strlen($kit->creator()->buildPayload($long, $amount)['description']), 'description at most 240 characters');
});

test('create: 201 stores the invoice; the open invoice is reused; a new one after it expires', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    $calls = 0;
    CurlFactory::$responder = static function () use (&$calls): array {
        ++$calls;
        $invoiceId = 'inv_' . str_repeat((string) $calls, 20);

        return [201, (string) json_encode([
            'invoice_id' => $invoiceId,
            'order_id' => '000000001',
            'payment_url' => 'https://payvify.io/pay/' . $invoiceId,
            'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1800) . '.000Z',
            'status' => 'pending',
        ])];
    };
    $url = $kit->creator()->paymentUrlFor($kit->orderLock()->load($id));
    eq('https://payvify.io/pay/inv_11111111111111111111', $url, 'payment page');
    $request = Curl::$requests[0];
    eq(['POST', 'https://payvify.io/api/v1/invoices'], [$request['method'], $request['uri']], 'endpoint');
    eq(TestKit::API_KEY, $request['headers']['X-Payvify-Key'], 'X-Payvify-Key');
    eq('application/json', $request['headers']['Content-Type'], 'Content-Type');
    eq('Payvify-Magento/1.0.0', $request['headers']['User-Agent'], 'User-Agent');
    eq('', $request['headers']['Expect'], 'no 100-continue');
    eq(20, $request['timeout'], '20 second timeout');
    eq(false, $request['options'][CURLOPT_FOLLOWLOCATION], 'redirects not followed');
    eq(CURLPROTO_HTTP | CURLPROTO_HTTPS, $request['options'][CURLOPT_PROTOCOLS], 'http and https only');
    eq('000000001', json_decode($request['body'], true)['order_id'], 'order id sent');
    $records = recordsOf($id);
    eq(['inv_11111111111111111111'], array_keys($records), 'stored');
    $record = $records['inv_11111111111111111111'];
    eq(['pending', '25.00', 'USD', 'order', '1', 'https://payvify.io'], [$record['status'], $record['amount'], $record['amount_currency'], $record['source'], $record['rate'], $record['api_base']], 'record');
    ok($record['expires_at'] > time() + 1700, 'expiry saved');
    $info = rowOf($id)['payment']['additional_information'];
    ok(is_string($info[InvoiceRecords::INFO_KEY]), 'kept as one string (Magento REST API)');
    eq('inv_11111111111111111111', $info['payvify_invoice_id'], 'current invoice');
    has(lastNote($id), 'Payvify invoice inv_11111111111111111111 created for 25.00 USD; the customer chooses the coin.', 'order comment');
    ok(FakeConnection::$locks >= 1, 'written under the row lock');

    eq($url, $kit->creator()->paymentUrlFor($kit->orderLock()->load($id)), 'open invoice reused');
    eq(1, $calls, 'no second invoice while the first is open');

    setRecord($id, 'inv_11111111111111111111', ['expires_at' => time() - 10, 'status' => 'expired']);
    eq('https://payvify.io/pay/inv_22222222222222222222', $kit->creator()->paymentUrlFor($kit->orderLock()->load($id)), 'new invoice after expiry');
    eq(2, $calls, 'second request');
    eq(['inv_11111111111111111111', 'inv_22222222222222222222'], array_keys(recordsOf($id)), 'both invoices kept');
    eq('inv_11111111111111111111', json_decode(Curl::$requests[1]['body'], true)['metadata']['replaces_invoice'], 'the new request names the invoice it replaces');
});

test('create: an API error shows the customer message and notes the reason for the merchant', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    $load = static function () use ($kit, $id) {
        return $kit->orderLock()->load($id);
    };
    CurlFactory::$responder = answer(400, ['error' => 'Validation failed', 'issues' => ['amount' => ['Amount must be at least 0.1']]]);
    $e = throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'API 400');
    eq(InvoiceCreator::CUSTOMER_ERROR, $e->getMessage(), 'customer message');
    eq('We could not start the crypto payment. Please try again or choose another payment method.', InvoiceCreator::CUSTOMER_ERROR, 'exact text');
    has(lastNote($id), 'Payvify did not create the invoice: HTTP 400: Validation failed (amount: Amount must be at least 0.1).', 'note');
    has($kit->log->text(), 'HTTP 400: Validation failed', 'logged for the admin');
    lacks($kit->log->text() . implode(' ', notesOf($id)), TestKit::API_KEY, 'the key is never written');
    eq([], recordsOf($id), 'nothing stored');

    CurlFactory::$responder = answer(401, ['error' => 'Invalid API key.']);
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'API 401');
    has(lastNote($id), 'HTTP 401: Invalid API key.', '401 noted');

    CurlFactory::$responder = answer(503, ['error' => 'Checkout is paused.', 'code' => 'CHECKOUT_PAUSED']);
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'API 503');
    has(lastNote($id), 'HTTP 503: Checkout is paused. [CHECKOUT_PAUSED]', '503 noted with the code');

    CurlFactory::$responder = static function (): array {
        return [0, ''];
    };
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'no answer');
    has(lastNote($id), 'No answer: Could not resolve host', 'network error noted');

    CurlFactory::$responder = created('inv_0123456789abcdef0123', 'javascript:alert(1)');
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'bad payment page');
    has(lastNote($id), 'without a usable invoice id or payment page address', 'bad answer noted');
    eq([], recordsOf($id), 'still nothing stored');

    $kit->set(['webhook_secret' => '']);
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'not configured');
    has(lastNote($id), 'not set up for this store view', 'configuration noted');
});

test('create: a GBP store is converted to USD with the Magento rate, and the rate is saved', function (): void {
    $kit = new TestKit();
    $gbp = ['order_currency_code' => 'GBP', 'base_currency_code' => 'GBP', 'grand_total' => '10.0000', 'base_grand_total' => '10.0000'];
    $sent = null;
    CurlFactory::$responder = static function (string $method, string $uri, string $body) use (&$sent): array {
        $sent = json_decode($body, true);

        return [201, (string) json_encode(['invoice_id' => 'inv_aaaaaaaaaaaaaaaaaaaa', 'order_id' => $sent['order_id'], 'payment_url' => 'https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa', 'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1800) . 'Z'])];
    };

    Currency::$rates = ['GBP' => ['USD' => 1.27]];
    $id = $kit->order($gbp);
    $kit->creator()->paymentUrlFor($kit->orderLock()->load($id));
    eq([12.7, 'USD'], [$sent['amount'], $sent['amount_currency']], 'converted to USD');
    $record = recordsOf($id)['inv_aaaaaaaaaaaaaaaaaaaa'];
    eq(['converted', '1.27', '12.70'], [$record['source'], $record['rate'], $record['amount']], 'rate saved with the invoice');
    has(lastNote($id), 'created for 12.70 USD (converted from 10.00 GBP at the Magento rate 1.27)', 'comment');

    $kit->set([]);
    Currency::$rates = ['USD' => ['GBP' => 0.8]];
    $id2 = $kit->order(['entity_id' => 2] + $gbp);
    $kit->creator()->paymentUrlFor($kit->orderLock()->load($id2));
    eq(12.5, $sent['amount'], 'reverse rate used (1 / 0.8)');

    $kit->set([]);
    Currency::$rates = [];
    $id3 = $kit->order(['entity_id' => 3] + $gbp);
    throws(function () use ($kit, $id3): void {
        $kit->creator()->paymentUrlFor($kit->orderLock()->load($id3));
    }, LocalizedException::class, 'no rate');
    has(lastNote($id3), 'no exchange rate from GBP to USD or EUR', 'reason noted');

    $kit->set([]);
    $id4 = $kit->order(['entity_id' => 4, 'order_currency_code' => 'GBP', 'base_currency_code' => 'EUR', 'grand_total' => '17.0000', 'base_grand_total' => '19.9900']);
    $kit->creator()->paymentUrlFor($kit->orderLock()->load($id4));
    eq([19.99, 'EUR'], [$sent['amount'], $sent['amount_currency']], 'EUR base sent as it is');
    has(lastNote($id4), 'the base currency total; the customer saw 17.00 GBP', 'comment');
});

// ---------------------------------------------------------------------------
// The webhook
// ---------------------------------------------------------------------------

test('webhook: the signature is checked first; missing or wrong answers 401 and changes nothing', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $body = TestKit::body();
    eq(401, $kit->processor()->handle($body, null)[0], 'missing header');
    eq(401, $kit->processor()->handle($body, '')[0], 'empty header');
    eq(401, $kit->webhook($body, TestKit::sign($body, 'whsec_' . str_repeat('9', 48)))[0], 'other secret');
    eq(401, $kit->webhook($body . ' ', TestKit::sign($body))[0], 'body changed after signing');
    eq([401, ['error' => 'Invalid signature.']], $kit->webhook($body, 'sha256=' . str_repeat('0', 64)), 'zero signature');
    eq('pending_payment', rowOf($id)['state'], 'order unchanged');
    eq(0, FakeConnection::$locks, 'no database work before the signature');
    $kit->set(['webhook_secret' => '']);
    eq(401, $kit->webhook($body)[0], 'no secret saved');
});

test('webhook: malformed JSON, missing or stale timestamp answer 400', function (): void {
    $kit = new TestKit();
    $kit->order([], [INV => []]);
    $bad = '{"invoice_id":';
    eq([400, ['error' => 'Malformed JSON.']], $kit->webhook($bad), 'malformed');
    eq(400, $kit->webhook(TestKit::body(['timestamp' => gmdate('Y-m-d\TH:i:s\Z', time() - 3600)]))[0], 'an hour old');
    eq(400, $kit->webhook(TestKit::body(['timestamp' => gmdate('Y-m-d\TH:i:s\Z', time() + 3600)]))[0], 'from the future');
    eq([400, ['error' => 'Missing or invalid timestamp.']], $kit->webhook(TestKit::body(['timestamp' => null])), 'no timestamp');
});

test('webhook: unknown order answers 404; an invoice the order does not have answers 400', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    eq(404, $kit->webhook(TestKit::body(['order_id' => '000000099']))[0], 'unknown order');
    eq([400, ['error' => 'invoice_id does not match the invoice stored for this order.']], $kit->webhook(TestKit::body(['invoice_id' => 'inv_ffffffffffffffffffff'])), 'invoice id mismatch');
    eq('pending_payment', rowOf($id)['state'], 'unchanged');
    has($kit->log->text(), 'is not an invoice this store created for that order', 'logged');
});

test('webhook: paid marks the order paid exactly once; the second webhook is a no-op', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    eq([200, ['result' => 'paid']], $kit->webhook(TestKit::body()), 'paid');
    $row = rowOf($id);
    eq(['processing', 'processing'], [$row['state'], $row['status']], 'Processing');
    eq(1, count($row['invoices']), 'one Magento invoice');
    $tx = '0x' . str_repeat('ab', 32);
    eq(['paid', $tx], [$row['invoices'][0]['state'], $row['invoices'][0]['transaction_id']], 'invoice paid offline with the transaction id');
    eq(1, count($row['transactions']), 'one transaction');
    eq([$tx, 'capture', true, INV], [$row['transactions'][0]['txn_id'], $row['transactions'][0]['type'], $row['transactions'][0]['is_closed'], $row['transactions'][0]['details']['raw_details_info']['payvify_invoice_id']], 'capture transaction');
    eq(25.0, (float) $row['base_total_paid'], 'total paid');
    eq('Payvify payment confirmed: 25.00 USDC on Base. Transaction: ' . $tx . ' Payvify invoice: ' . INV . '.', lastNote($id), 'order note');
    eq(['paid', $tx, 'base', 'USDC', '25.00'], [recordsOf($id)[INV]['status'], recordsOf($id)[INV]['tx_hash'], recordsOf($id)[INV]['network'], recordsOf($id)[INV]['currency'], recordsOf($id)[INV]['pay_amount']], 'record');
    eq(['paid', $tx], [$row['payment']['additional_information']['payvify_status'], $row['payment']['additional_information']['payvify_tx_hash']], 'payment info');
    eq(['000000001'], OrderSender::$sent, 'order email sent once paid');
    eq(['000000001'], InvoiceSender::$sent, 'invoice email');
    ok(FakeConnection::$locks > 0, 'row lock taken');

    $notes = count(notesOf($id));
    eq([200, ['result' => 'already_paid']], $kit->webhook(TestKit::body()), 'second webhook');
    eq(1, count(rowOf($id)['invoices']), 'still one invoice');
    eq(1, count(rowOf($id)['transactions']), 'still one transaction');
    eq($notes, count(notesOf($id)), 'no new note');
    eq(['000000001'], OrderSender::$sent, 'no second email');
});

test('webhook: an amount mismatch adds a note (once) and leaves the order waiting', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $short = TestKit::body(['requested_amount' => 20.0, 'base_amount' => 20.0]);
    eq([200, ['result' => 'amount_mismatch']], $kit->webhook($short), 'answered 200');
    eq(['pending_payment', 0], [rowOf($id)['state'], count(rowOf($id)['invoices'])], 'not paid');
    has(lastNote($id), 'does not match this order, so the order was not changed.', 'note');
    has(lastNote($id), 'Payvify reports 20.00 USD, the order total is 25.00 USD.', 'reason');
    eq('review', recordsOf($id)[INV]['status'], 'invoice needs review');
    $notes = count(notesOf($id));
    $kit->webhook($short);
    eq($notes, count(notesOf($id)), 'noted once');
    $usdTampered = TestKit::body(['base_amount' => 24.0]);
    $other = $kit->order(['entity_id' => 2, 'increment_id' => '000000002'], ['inv_bbbbbbbbbbbbbbbbbbbb' => []]);
    eq([200, ['result' => 'amount_mismatch']], $kit->webhook(TestKit::body(['order_id' => '000000002', 'invoice_id' => 'inv_bbbbbbbbbbbbbbbbbbbb', 'base_amount' => 24.0])), 'USD value checked too');
    eq('pending_payment', rowOf($other)['state'], 'second order not paid');
    unset($usdTampered);
});

test('webhook: EUR invoices are checked in EUR (requested_amount)', function (): void {
    $kit = new TestKit();
    $id = $kit->order(['order_currency_code' => 'EUR', 'grand_total' => '19.9900', 'base_currency_code' => 'USD', 'base_grand_total' => '21.5900'], [INV => ['amount' => '19.99', 'amount_currency' => 'EUR']]);
    eq([200, ['result' => 'amount_mismatch']], $kit->webhook(TestKit::body(['requested_amount' => null, 'amount_currency' => null, 'base_amount' => 21.59])), 'without requested_amount an EUR invoice cannot be checked');
    $kit2 = new TestKit();
    $id2 = $kit2->order(['order_currency_code' => 'EUR', 'grand_total' => '19.9900', 'base_currency_code' => 'USD', 'base_grand_total' => '21.5900'], [INV => ['amount' => '19.99', 'amount_currency' => 'EUR']]);
    eq([200, ['result' => 'paid']], $kit2->webhook(TestKit::body(['requested_amount' => 19.99, 'amount_currency' => 'EUR', 'base_amount' => 21.59, 'currency' => 'EURC'])), 'EUR paid');
    eq('processing', rowOf($id2)['state'], 'paid');
    unset($id);
});

test('webhook: expired adds the note once; the order keeps waiting', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $expired = TestKit::body(['event' => 'invoice.expired', 'status' => 'expired', 'tx_hash' => null, 'paid_at' => null]);
    eq([200, ['result' => 'expired']], $kit->webhook($expired), 'expired');
    eq('pending_payment', rowOf($id)['state'], 'still waiting');
    ok(strpos(lastNote($id), 'Payvify invoice expired without payment') === 0, 'note: ' . lastNote($id));
    eq('expired', rowOf($id)['payment']['additional_information']['payvify_status'], 'status shown');
    $notes = count(notesOf($id));
    eq([200, ['result' => 'unchanged']], $kit->webhook($expired), 'again');
    eq($notes, count(notesOf($id)), 'noted once');
});

test('webhook: pending and confirming are recorded without notes', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $notes = count(notesOf($id));
    eq([200, ['result' => 'open']], $kit->webhook(TestKit::body(['status' => 'confirming', 'event' => 'invoice.confirming'])), 'confirming');
    eq('confirming', recordsOf($id)[INV]['status'], 'recorded');
    eq([200, ['result' => 'unchanged']], $kit->webhook(TestKit::body(['status' => 'confirming'])), 'same again');
    eq($notes, count(notesOf($id)), 'no notes');
    eq('pending_payment', rowOf($id)['state'], 'still waiting');
});

test('webhook: a payment for a canceled order is noted for review; the order is not changed', function (): void {
    $kit = new TestKit();
    $id = $kit->order(['state' => 'canceled', 'status' => 'canceled'], [INV => []]);
    eq([200, ['result' => 'needs_review']], $kit->webhook(TestKit::body()), 'answered 200');
    eq('canceled', rowOf($id)['state'], 'still canceled');
    eq(0, count(rowOf($id)['invoices']), 'not invoiced');
    has(lastNote($id), 'but the order is in the status "Canceled", so it was not changed.', 'review note');
    has($kit->log->text(), 'needs a review', 'logged');
});

test('webhook: a late payment of an older invoice counts; a second payment is flagged', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [
        'inv_aaaaaaaaaaaaaaaaaaaa' => ['status' => 'expired', 'created_at' => time() - 7200, 'expires_at' => time() - 5400],
        'inv_bbbbbbbbbbbbbbbbbbbb' => ['status' => 'pending', 'created_at' => time() - 60],
    ]);
    eq([200, ['result' => 'paid']], $kit->webhook(TestKit::body(['invoice_id' => 'inv_aaaaaaaaaaaaaaaaaaaa'])), 'the expired invoice was paid late');
    eq('processing', rowOf($id)['state'], 'paid');
    eq([200, ['result' => 'paid_elsewhere']], $kit->webhook(TestKit::body(['invoice_id' => 'inv_bbbbbbbbbbbbbbbbbbbb', 'tx_hash' => '0x' . str_repeat('cd', 32)])), 'second invoice paid too');
    has(lastNote($id), 'If the customer paid twice, refund the extra payment from your wallet.', 'note');
    eq(1, count(rowOf($id)['invoices']), 'invoiced once');
});

test('webhook: each store view checks its own secret', function (): void {
    $kit = new TestKit();
    $kit->addSecondStore();
    $id = $kit->order(['store_id' => 2], [INV => []]);
    $body = TestKit::body();
    eq([401, ['error' => 'Invalid signature for the store view of this order.']], $kit->webhook($body, TestKit::sign($body, TestKit::SECRET)), 'signed for store view 1');
    eq('pending_payment', rowOf($id)['state'], 'unchanged');
    eq([200, ['result' => 'paid']], $kit->webhook($body, TestKit::sign($body, TestKit::SECRET_STORE_2)), 'signed for store view 2');
});

test('webhook: two store views with the same order number find the right order', function (): void {
    $kit = new TestKit();
    $kit->addSecondStore(TestKit::SECRET);
    $first = $kit->order(['increment_id' => '100000001'], ['inv_aaaaaaaaaaaaaaaaaaaa' => []]);
    $second = $kit->order(['entity_id' => 2, 'increment_id' => '100000001', 'store_id' => 2], ['inv_bbbbbbbbbbbbbbbbbbbb' => []]);
    eq([200, ['result' => 'paid']], $kit->webhook(TestKit::body(['order_id' => '100000001', 'invoice_id' => 'inv_aaaaaaaaaaaaaaaaaaaa'])), 'first');
    eq(['processing', 'pending_payment'], [rowOf($first)['state'], rowOf($second)['state']], 'only the owner of the invoice');
});

test('webhook controller: a database error rolls back and answers 500, so Payvify retries', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $body = TestKit::body();
    \Magento\Framework\DB\Transaction::$failNext = true;
    $result = webhookController($kit, $body, TestKit::sign($body));
    eq(500, $result->code, '500');
    eq(['pending_payment', 0, 0], [rowOf($id)['state'], count(rowOf($id)['invoices']), count(rowOf($id)['transactions'])], 'rolled back');
    eq('pending', recordsOf($id)[INV]['status'], 'record rolled back');
    eq(0, FakeDb::$level, 'transaction closed');
    has($kit->log->text(), 'Webhook could not be processed', 'logged');
    $retry = webhookController($kit, $body, TestKit::sign($body));
    eq([200, ['result' => 'paid']], [$retry->code, $retry->data], 'retry succeeds');
    eq('no-store', $retry->headers['Cache-Control'], 'not cached');
});

test('webhook controller: no form key needed, large bodies refused', function (): void {
    $kit = new TestKit();
    $kit->order([], [INV => []]);
    $request = new HttpRequest();
    $controller = new \Payvify\Payment\Controller\Webhook\Index($request, new JsonFactory(), $kit->processor(), $kit->logger());
    eq(true, $controller->validateForCsrf($request), 'CSRF check skipped (the signature authenticates)');
    eq(null, $controller->createCsrfValidationException($request), 'no CSRF exception');
    $big = str_repeat('x', 70000);
    eq(413, webhookController($kit, $big, TestKit::sign($big))->code, 'too large');
    eq(401, webhookController($kit, TestKit::body(), null)->code, 'no signature');
});

// ---------------------------------------------------------------------------
// Status check (return page and cron)
// ---------------------------------------------------------------------------

test('status check: GET from the configured Payvify URL applies the same rules', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    CurlFactory::$responder = statusAnswer();
    eq('paid', $kit->updater()->checkOrder($id, 'status check'), 'paid');
    eq('processing', rowOf($id)['state'], 'order paid');
    $request = Curl::$requests[0];
    eq(['GET', 'https://payvify.io/api/v1/invoices/' . INV], [$request['method'], $request['uri']], 'GET endpoint');
    ok(!isset($request['headers']['X-Payvify-Key']), 'no key on GET');
    eq(10, $request['timeout'], 'timeout');
    has(lastNote($id), 'Payvify payment confirmed: 25.00 USDC on Solana. Transaction: 5KKK', 'note');
    eq('none', $kit->updater()->checkOrder($id, 'status check'), 'nothing left to check');
});

test('status check: wrong order, unknown invoice, amount mismatch, plain http', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    CurlFactory::$responder = statusAnswer(['order_id' => '000000777']);
    eq('error', $kit->updater()->checkOrder($id, 'status check'), 'another order');
    eq('pending_payment', rowOf($id)['state'], 'not applied');
    has($kit->log->text(), 'for another order (000000777)', 'logged');
    CurlFactory::$responder = answer(404, ['error' => 'Invoice not found.']);
    eq('error', $kit->updater()->checkOrder($id, 'status check'), '404');
    has($kit->log->text(), 'Was the Payvify URL changed?', 'hint logged');
    CurlFactory::$responder = statusAnswer(['requested_amount' => 2.5, 'base_amount' => 2.5]);
    eq('amount_mismatch', $kit->updater()->checkOrder($id, 'status check'), 'mismatch');
    eq('pending_payment', rowOf($id)['state'], 'still waiting');
    $kit->set(['api_base' => 'http://payvify.io']);
    $before = count(Curl::$requests);
    eq('not_configured', $kit->updater()->checkOrder($id, 'status check'), 'plain http is not authoritative');
    eq($before, count(Curl::$requests), 'no request');
});

test('cron: at most 20 orders per run, each in turn, then from the start again', function (): void {
    $kit = new TestKit();
    for ($i = 1; $i <= 25; ++$i) {
        $kit->order(['entity_id' => $i, 'increment_id' => sprintf('%09d', $i)], [sprintf('inv_%020d', $i) => []]);
    }
    $kit->order(['entity_id' => 26, 'created_at' => gmdate('Y-m-d H:i:s', time() - 3 * 86400)], ['inv_' . str_repeat('6', 20) => []]);
    $kit->order(['entity_id' => 27, 'state' => 'processing'], ['inv_' . str_repeat('7', 20) => []]);
    FakeDb::insertOrder(['entity_id' => 28], 'checkmo', []);
    $kit->order(['entity_id' => 29]);
    CurlFactory::$responder = static function (string $method, string $uri): array {
        $invoiceId = (string) substr($uri, strrpos($uri, '/') + 1);
        $n = (int) substr($invoiceId, 4);

        return [200, (string) json_encode(['invoice_id' => $invoiceId, 'order_id' => sprintf('%09d', $n), 'status' => 'pending'])];
    };
    $cron = new \Payvify\Payment\Cron\PollPending($kit->finder(), $kit->updater(), new FlagManager(), $kit->logger());
    $cron->execute();
    eq(20, count(Curl::$requests), 'first run: 20');
    eq(20, FlagManager::$flags['payvify_poll_cursor'], 'cursor after the 20th');
    $cron->execute();
    eq(25, count(Curl::$requests), 'second run: the other 5');
    eq(0, FlagManager::$flags['payvify_poll_cursor'], 'back to the start');
    $asked = array_map(static function (array $r): string {
        return (string) substr($r['uri'], strrpos($r['uri'], '/') + 1);
    }, Curl::$requests);
    eq(25, count(array_unique($asked)), 'every waiting order once');
    ok(!in_array('inv_' . str_repeat('6', 20), $asked, true), 'older than 48 hours: skipped');
    ok(!in_array('inv_' . str_repeat('7', 20), $asked, true), 'paid orders: skipped');
    $cron->execute();
    eq(45, count(Curl::$requests), 'third run starts again');
});

// ---------------------------------------------------------------------------
// Storefront controllers
// ---------------------------------------------------------------------------

test('redirect: creates the invoice and opens the payment page; reuses it; paid orders go to success', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    $calls = 0;
    CurlFactory::$responder = static function () use (&$calls): array {
        ++$calls;

        return [201, (string) json_encode(['invoice_id' => INV, 'order_id' => '000000001', 'payment_url' => 'https://payvify.io/pay/' . INV, 'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1800) . 'Z'])];
    };
    $messages = new StubMessages();
    $result = redirectController($kit, sessionFor($id), $messages)->execute();
    eq('https://payvify.io/pay/' . INV, $result->url, 'payment page');
    $again = redirectController($kit, sessionFor($id), $messages)->execute();
    eq('https://payvify.io/pay/' . INV, $again->url, 'same page');
    eq(1, $calls, 'one invoice');
    CurlFactory::$responder = statusAnswer();
    $kit->updater()->checkOrder($id, 'status check');
    eq('checkout/onepage/success', redirectController($kit, sessionFor($id), $messages)->execute()->path, 'paid: success page');
    eq([], $messages->messages, 'no messages');
});

test('redirect: when the first invoice fails, the order is canceled and the cart restored', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    CurlFactory::$responder = answer(503, ['error' => 'Checkout is paused.', 'code' => 'CHECKOUT_PAUSED']);
    $session = sessionFor($id);
    $messages = new StubMessages();
    $result = redirectController($kit, $session, $messages)->execute();
    eq('checkout/cart', $result->path, 'back to the cart');
    eq([['error', InvoiceCreator::CUSTOMER_ERROR]], $messages->messages, 'customer message');
    eq('canceled', rowOf($id)['state'], 'order canceled');
    ok($session->restored, 'cart restored');
    has(lastNote($id), 'The order was canceled and the customer got the cart back', 'note');
});

test('redirect: a signed pay-again link works without the session; a wrong token does not', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], ['inv_aaaaaaaaaaaaaaaaaaaa' => ['status' => 'expired', 'expires_at' => time() - 100]]);
    CurlFactory::$responder = created(INV);
    $token = $kit->tokens()->create($kit->orderLock()->load($id));
    $messages = new StubMessages();
    $result = redirectController($kit, new CheckoutSession(), $messages, ['order' => '000000001', 'token' => $token])->execute();
    eq('https://payvify.io/pay/' . INV, $result->url, 'new invoice for the signed link');
    $bad = redirectController($kit, new CheckoutSession(), $messages, ['order' => '000000001', 'token' => str_repeat('0', 64)])->execute();
    eq('checkout/cart', $bad->path, 'wrong token');
    eq('error', $messages->messages[0][0] ?? '', 'error message');
    eq('pending_payment', rowOf($id)['state'], 'not canceled (it already had an invoice)');
});

test('return: paid goes to success; still open back to Payvify; expired starts a new payment', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $token = $kit->tokens()->create($kit->orderLock()->load($id));

    CurlFactory::$responder = statusAnswer(['status' => 'pending', 'tx_hash' => null]);
    $open = returnController($kit, sessionFor($id), new StubMessages(), ['order' => '000000001', 'token' => $token])->execute();
    eq('https://payvify.io/pay/' . INV, $open->url, 'open: back to the payment page');

    CurlFactory::$responder = statusAnswer(['status' => 'confirming']);
    $messages = new StubMessages();
    $confirming = returnController($kit, sessionFor($id), $messages, ['order' => '000000001', 'token' => $token])->execute();
    eq('checkout/onepage/success', $confirming->path, 'confirming: success page');
    eq('notice', $messages->messages[0][0] ?? '', 'with a notice');
    has($messages->messages[0][1] ?? '', 'waiting for blockchain confirmations', 'notice text');

    CurlFactory::$responder = statusAnswer();
    $messages = new StubMessages();
    $paid = returnController($kit, new CheckoutSession(), $messages, ['order' => '000000001', 'token' => $token])->execute();
    eq('https://shop.example/', $paid->url, 'another browser: home page');
    eq([['success', 'Thank you. Your payment for order #000000001 was received.']], $messages->messages, 'success message');
    eq('processing', rowOf($id)['state'], 'paid by the return check');

    $kit2 = new TestKit();
    $id2 = $kit2->order([], [INV => []]);
    CurlFactory::$responder = statusAnswer(['status' => 'expired', 'tx_hash' => null]);
    $expired = returnController($kit2, sessionFor($id2), new StubMessages())->execute();
    has($expired->url, 'https://shop.example/payvify/redirect?order=000000001&token=', 'expired: a new payment');
    ok(strpos(lastNote($id2), 'Payvify invoice expired without payment') === 0, 'expired noted');

    $none = returnController($kit2, new CheckoutSession(), new StubMessages(), ['order' => '000000001', 'token' => 'bad'])->execute();
    eq('checkout/cart', $none->path, 'unknown link');
});

test('create: 200 and 201 alike; an invoice Payvify hands back that the order does not have yet is stored, never noted as created', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    CurlFactory::$responder = answer(200, [
        'invoice_id' => INV,
        'order_id' => '000000001',
        'status' => 'pending',
        'payment_url' => 'https://payvify.io/pay/' . INV,
        'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1500) . '.000Z',
    ]);
    eq('https://payvify.io/pay/' . INV, $kit->creator()->paymentUrlFor($kit->orderLock()->load($id)), 'payment page');
    eq([INV], array_keys(recordsOf($id)), 'stored');
    has(lastNote($id), 'Payvify invoice ' . INV . ' (already open for this order, used again) for 25.00 USD', 'comment says it was already open');
    lacks(implode(' ', notesOf($id)), 'created for', 'no "created" comment');
    ok(!isset(json_decode(Curl::$requests[0]['body'], true)['metadata']['replaces_invoice']), 'a first invoice replaces nothing');
});

test('create: an invoice with two minutes or less left is replaced (the request names it); a 200 with that same invoice adds nothing', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], ['inv_aaaaaaaaaaaaaaaaaaaa' => ['expires_at' => time() + 90]]);
    CurlFactory::$responder = created(INV);
    eq('https://payvify.io/pay/' . INV, $kit->creator()->paymentUrlFor($kit->orderLock()->load($id)), 'new invoice');
    eq('inv_aaaaaaaaaaaaaaaaaaaa', json_decode(Curl::$requests[0]['body'], true)['metadata']['replaces_invoice'], 'names the invoice it replaces');
    eq(['inv_aaaaaaaaaaaaaaaaaaaa', INV], array_keys(recordsOf($id)), 'both kept: a late payment of the old one still counts');
    has(lastNote($id), 'Payvify invoice ' . INV . ' created for 25.00 USD', 'created comment');

    $kit2 = new TestKit();
    $id2 = $kit2->order([], ['inv_aaaaaaaaaaaaaaaaaaaa' => ['expires_at' => time() + 60, 'status' => 'pending']]);
    $before = notesOf($id2);
    CurlFactory::$responder = answer(200, [
        'invoice_id' => 'inv_aaaaaaaaaaaaaaaaaaaa',
        'order_id' => '000000001',
        'status' => 'pending',
        'payment_url' => 'https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa',
        'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 60) . '.000Z',
    ]);
    eq('https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa', $kit2->creator()->paymentUrlFor($kit2->orderLock()->load($id2)), 'sent to the invoice the order has');
    eq(['inv_aaaaaaaaaaaaaaaaaaaa'], array_keys(recordsOf($id2)), 'still one record');
    eq($before, notesOf($id2), 'no comment');

    $kit3 = new TestKit();
    $id3 = $kit3->order([], ['inv_aaaaaaaaaaaaaaaaaaaa' => ['expires_at' => time() + 600]]);
    CurlFactory::$responder = created(INV);
    eq('https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa', $kit3->creator()->paymentUrlFor($kit3->orderLock()->load($id3)), 'ten minutes left: reused');
    eq([], Curl::$requests, 'no request');
});

test('create: an answer for another order or another shop is never stored', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    $load = static function () use ($kit, $id) {
        return $kit->orderLock()->load($id);
    };
    $answer = ['invoice_id' => INV, 'order_id' => '000000777', 'status' => 'pending', 'payment_url' => 'https://payvify.io/pay/' . INV, 'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1800) . '.000Z'];
    CurlFactory::$responder = answer(200, $answer);
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'another order');
    has(lastNote($id), 'it is the invoice of order 000000777, not 000000001', 'reason noted');
    has(lastNote($id), 'Each shop must use its own Payvify store and API key', 'what to do');

    $answer['order_id'] = '000000001';
    $answer['metadata'] = ['platform' => 'magento', 'order_ref' => '000000001', 'store_url' => 'https://other-shop.example/'];
    CurlFactory::$responder = answer(200, $answer);
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'another shop');
    has(lastNote($id), 'its store_url is https://other-shop.example/', 'store named');
    unset($answer['order_id'], $answer['metadata']);
    CurlFactory::$responder = answer(201, $answer);
    throws(function () use ($kit, $load): void {
        $kit->creator()->paymentUrlFor($load());
    }, LocalizedException::class, 'no order id');
    eq([], recordsOf($id), 'nothing stored');

    $records = new InvoiceRecords();
    eq('', $records->answerMismatch(['order_id' => '000000001'], ['order_id' => '000000001', 'metadata' => ['store_url' => 'x']]), 'no metadata in the answer: the order id is enough');
});

test('create: one request per order at a time (named lock); a request that waited reuses what the first stored', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    $calls = 0;
    CurlFactory::$responder = static function () use (&$calls): array {
        ++$calls;

        return [201, (string) json_encode(['invoice_id' => INV, 'order_id' => '000000001', 'payment_url' => 'https://payvify.io/pay/' . INV, 'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 1800) . '.000Z'])];
    };
    $first = $kit->orderLock()->load($id);
    $second = $kit->orderLock()->load($id);
    eq('https://payvify.io/pay/' . INV, $kit->creator()->paymentUrlFor($first), 'first request');
    eq(2, count(FakeConnection::$namedLockLog), 'lock taken and released');
    ok(strpos(FakeConnection::$namedLockLog[0], 'get payvify_order_') === 0 && substr(FakeConnection::$namedLockLog[0], -2) === '_' . $id, 'per order: ' . FakeConnection::$namedLockLog[0]);
    eq('release' . substr(FakeConnection::$namedLockLog[0], 3), FakeConnection::$namedLockLog[1], 'released');
    eq([], FakeConnection::$namedLocks, 'nothing held');
    // The second request loaded the order before the first stored its invoice; it reads it again under the lock.
    eq('https://payvify.io/pay/' . INV, $kit->creator()->paymentUrlFor($second), 'second request');
    eq(1, $calls, 'one invoice');

    // When the lock is held elsewhere past the wait, the request still goes on (Payvify hands back a repeated request).
    FakeConnection::$namedLocks[substr(FakeConnection::$namedLockLog[0], 4)] = true;
    setRecord($id, INV, ['status' => 'expired', 'expires_at' => time() - 5]);
    $kit->creator()->paymentUrlFor($kit->orderLock()->load($id));
    eq(2, $calls, 'went on without the lock');
});

test('redirect: before replacing an invoice about to expire Payvify is asked; a last-moment payment is never asked for twice', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => ['expires_at' => time() + 30]]);
    CurlFactory::$responder = statusAnswer();
    $messages = new StubMessages();
    $result = redirectController($kit, sessionFor($id), $messages)->execute();
    eq('checkout/onepage/success', $result->path, 'paid: success page');
    eq('processing', rowOf($id)['state'], 'paid by the check');
    eq(['GET'], array_column(Curl::$requests, 'method'), 'no new invoice');

    $kit2 = new TestKit();
    $id2 = $kit2->order([], [INV => ['expires_at' => time() + 30]]);
    CurlFactory::$responder = statusAnswer(['status' => 'confirming']);
    $result = redirectController($kit2, sessionFor($id2), new StubMessages())->execute();
    eq('https://payvify.io/pay/' . INV, $result->url, 'confirming: back to its payment page');
    eq(['GET'], array_column(Curl::$requests, 'method'), 'no new invoice while it confirms');

    $kit3 = new TestKit();
    $id3 = $kit3->order([], [INV => ['expires_at' => time() + 30]]);
    CurlFactory::$responder = static function (string $method, string $uri): array {
        if ($method === 'GET') {
            return statusAnswer(['status' => 'pending', 'tx_hash' => null, 'expires_at' => gmdate('Y-m-d\TH:i:s', time() + 30) . '.000Z'])($method, $uri);
        }

        return created('inv_bbbbbbbbbbbbbbbbbbbb')();
    };
    $result = redirectController($kit3, sessionFor($id3), new StubMessages())->execute();
    eq('https://payvify.io/pay/inv_bbbbbbbbbbbbbbbbbbbb', $result->url, 'still pending: a new invoice with a full window');
    eq(['GET', 'POST'], array_column(Curl::$requests, 'method'), 'asked first');
});

test('redirect: a failed first attempt leaves the order open when another request stored an invoice meanwhile', function (): void {
    $kit = new TestKit();
    $id = $kit->order();
    // While this request waits for Payvify, another one (a reload) stores the invoice the customer was sent to.
    CurlFactory::$responder = static function () use ($id): array {
        setRecord($id, INV, ['payment_url' => 'https://payvify.io/pay/' . INV, 'expires_at' => time() + 1800, 'created_at' => time(), 'status' => 'pending', 'amount' => '25.00', 'amount_currency' => 'USD']);

        return [0, ''];
    };
    $session = sessionFor($id);
    $messages = new StubMessages();
    $result = redirectController($kit, $session, $messages)->execute();
    eq('checkout/cart', $result->path, 'this request failed');
    eq('pending_payment', rowOf($id)['state'], 'the order is not canceled');
    ok(!$session->restored, 'the cart is not restored');
});

test('pending-order cleanup: a Payvify order whose invoice can still be paid, or whose payment is confirming, is not canceled', function (): void {
    $kit = new TestKit();
    $open = $kit->order(['entity_id' => 1], [INV => ['expires_at' => time() + 600]]);
    $confirming = $kit->order(['entity_id' => 2], ['inv_aaaaaaaaaaaaaaaaaaaa' => ['status' => 'confirming', 'expires_at' => time() - 7200]]);
    $expired = $kit->order(['entity_id' => 3], ['inv_bbbbbbbbbbbbbbbbbbbb' => ['status' => 'expired', 'expires_at' => time() - 7200]]);
    $lapsed = $kit->order(['entity_id' => 4], ['inv_cccccccccccccccccccc' => ['status' => 'pending', 'expires_at' => time() - 60]]);
    $other = FakeDb::insertOrder(['entity_id' => 5], 'checkmo');
    $management = new StubOrderManagement();
    $cancelPlugin = new \Payvify\Payment\Plugin\OrderCancelPlugin($kit->guard());
    $cancel = static function (int $orderId) use ($cancelPlugin, $management) {
        return $cancelPlugin->aroundCancel($management, static function ($id) use ($management) {
            return $management->cancel($id);
        }, $orderId);
    };
    // Magento's cleanup, intercepted as Magento would: its cancel calls go through the cancel plugin.
    $interceptedManagement = new class ($cancel) implements \Magento\Sales\Api\OrderManagementInterface {
        /** @var callable */
        private $cancel;

        public function __construct(callable $cancel)
        {
            $this->cancel = $cancel;
        }

        public function cancel($id)
        {
            return ($this->cancel)((int) $id);
        }
    };
    $cleanup = new \Magento\Sales\Model\CronJob\CleanExpiredOrders($interceptedManagement, [$open, $confirming, $expired, $lapsed, $other]);
    (new \Payvify\Payment\Plugin\CleanExpiredOrdersPlugin($kit->guard()))->aroundExecute($cleanup, static function () use ($cleanup) {
        return $cleanup->execute();
    });
    eq('pending_payment', rowOf($open)['state'], 'open invoice: kept');
    eq('pending_payment', rowOf($confirming)['state'], 'confirming: kept');
    eq('canceled', rowOf($expired)['state'], 'expired: canceled');
    eq('canceled', rowOf($lapsed)['state'], 'past its expiry: canceled');
    eq('canceled', rowOf($other)['state'], 'other payment methods: canceled as usual');
    has($kit->log->text(), 'stays in Pending Payment after its Pending Payment Order Lifetime', 'logged');

    // Outside the cleanup (an admin, another module) nothing is held back.
    $kit2 = new TestKit();
    $id = $kit2->order([], [INV => ['expires_at' => time() + 600]]);
    eq(true, (new \Payvify\Payment\Plugin\OrderCancelPlugin($kit2->guard()))->aroundCancel($management, static function ($orderId) use ($management) {
        return $management->cancel($orderId);
    }, $id), 'canceled by an admin');
    eq('canceled', rowOf($id)['state'], 'canceled');
});

// ---------------------------------------------------------------------------
// Checkout availability and admin notice
// ---------------------------------------------------------------------------

test('availability: hidden at checkout without settings or without a USD or EUR amount', function (): void {
    $check = static function (TestKit $kit, array $quote, string $code = 'payvify'): bool {
        $method = new class($code) {
            /** @var string */
            private $code;

            public function __construct(string $code)
            {
                $this->code = $code;
            }

            public function getCode(): string
            {
                return $this->code;
            }
        };
        $result = new DataObject(['is_available' => true]);
        $event = new \Magento\Framework\Event\Event(['method_instance' => $method, 'result' => $result, 'quote' => new DataObject($quote)]);
        (new \Payvify\Payment\Observer\PaymentMethodAvailability($kit->config(), $kit->amounts()))->execute(new \Magento\Framework\Event\Observer(['event' => $event]));

        return (bool) $result->getData('is_available');
    };
    $usd = ['store_id' => 1, 'quote_currency_code' => 'USD', 'grand_total' => 10, 'base_currency_code' => 'USD', 'base_grand_total' => 10];
    $gbp = ['store_id' => 1, 'quote_currency_code' => 'GBP', 'grand_total' => 10, 'base_currency_code' => 'GBP', 'base_grand_total' => 10];
    $kit = new TestKit();
    ok($check($kit, $usd), 'USD cart: shown');
    ok(!$check($kit, $gbp), 'GBP without a rate: hidden');
    Currency::$rates = ['GBP' => ['USD' => 1.27]];
    ok($check(new TestKit(), $gbp) === false, 'new kit resets rates');
    $kit = new TestKit();
    Currency::$rates = ['GBP' => ['USD' => 1.27]];
    ok($check($kit, $gbp), 'GBP with a rate: shown');
    ok(!$check($kit, ['grand_total' => 0.05, 'base_grand_total' => 0.05] + $usd), 'below 0.10: hidden');
    $kit->set(['api_key' => '']);
    ok(!$check($kit, $usd), 'no API key: hidden');
    ok($check($kit, $usd, 'checkmo'), 'other methods untouched');
});

test('admin notice: says why Payvify is hidden', function (): void {
    $kit = new TestKit();
    $notice = new \Payvify\Payment\Model\System\Message\ConfigurationNotice($kit->config(), $kit->amounts(), $kit->stores);
    ok(!$notice->isDisplayed(), 'all good: no notice');
    $kit->stores->stores[1]->setData('base_currency_code', 'GBP');
    $notice = new \Payvify\Payment\Model\System\Message\ConfigurationNotice($kit->config(), $kit->amounts(), $kit->stores);
    ok($notice->isDisplayed(), 'GBP without a rate');
    has((string) $notice->getText(), 'the base currency is GBP', 'text');
    has((string) $notice->getText(), 'Stores > Currency Rates', 'where to fix it');
    eq(2, $notice->getSeverity(), 'major');
    $kit->set(['webhook_secret' => '']);
    $notice = new \Payvify\Payment\Model\System\Message\ConfigurationNotice($kit->config(), $kit->amounts(), $kit->stores);
    has((string) $notice->getText(), 'the API key, the webhook secret or the Payvify URL is missing', 'settings missing');
    $kit->set(['active' => '0']);
    $notice = new \Payvify\Payment\Model\System\Message\ConfigurationNotice($kit->config(), $kit->amounts(), $kit->stores);
    ok(!$notice->isDisplayed(), 'disabled: no notice');
});

// ---------------------------------------------------------------------------
// Logging, client, token, admin Test connection
// ---------------------------------------------------------------------------

test('logger: keys, secrets and signatures are never written; debug only when enabled', function (): void {
    $kit = new TestKit();
    $kit->logger()->warning('key ' . TestKit::API_KEY . ' secret ' . TestKit::SECRET, [
        'api_key' => 'x',
        'nested' => ['webhook_secret' => 'y', 'note' => 'z ' . TestKit::SECRET],
        'header' => 'sha256=' . str_repeat('a', 64),
    ]);
    $text = $kit->log->text();
    lacks($text, TestKit::API_KEY, 'no key');
    lacks($text, TestKit::SECRET, 'no secret');
    lacks($text, str_repeat('a', 64), 'no signature');
    has($text, '[hidden]', 'masked');
    $kit->logger()->debug('debug line');
    has($kit->log->text(), 'debug line', 'debug on');
    $kit->set(['debug' => '0']);
    $kit->logger()->debug('quiet line');
    lacks($kit->log->text(), 'quiet line', 'debug off');
    $kit->logger()->error('error line');
    has($kit->log->text(), 'error line', 'errors always');
});

test('client: Test connection reads 400 as a valid key; errors are described', function (): void {
    $kit = new TestKit();
    $client = $kit->client();
    $cases = [[400, 'valid'], [401, 'invalid_key'], [403, 'suspended'], [500, 'unreachable'], [429, 'unreachable'], [0, 'unreachable']];
    foreach ($cases as [$status, $expected]) {
        CurlFactory::$responder = $status === 0
            ? static function (): array {
                return [0, ''];
            }
            : answer($status, ['error' => 'x']);
        eq($expected, $client->testConnection('https://payvify.io', TestKit::API_KEY)['result'], 'HTTP ' . $status);
    }
    $last = end(Curl::$requests);
    eq(['{}', TestKit::API_KEY], [$last['body'], $last['headers']['X-Payvify-Key']], 'empty body with the key');
    eq(
        'HTTP 400: Validation failed (amount: Expected number; order_id: Required) [VALIDATION]',
        \Payvify\Payment\Model\Api\Client::describeError(['status' => 400, 'body' => ['error' => 'Validation failed', 'issues' => ['amount' => ['Expected number'], 'order_id' => ['Required']], 'code' => 'VALIDATION'], 'error' => 'Validation failed']),
        'description'
    );
    CurlFactory::$responder = static function (): array {
        return [502, '<html>Bad gateway</html>'];
    };
    $response = $client->getInvoice('https://payvify.io', INV);
    eq([502, null, 'The answer was not JSON.'], [$response['status'], $response['body'], $response['error']], 'HTML answer');
});

test('order token: valid for its own order only', function (): void {
    $kit = new TestKit();
    $order = $kit->orderLock()->load($kit->order());
    $other = $kit->orderLock()->load($kit->order(['entity_id' => 2]));
    $token = $kit->tokens()->create($order);
    ok(preg_match('/^[a-f0-9]{64}$/', $token) === 1, 'hex HMAC');
    ok($kit->tokens()->isValid($order, $token), 'valid');
    ok(!$kit->tokens()->isValid($other, $token), 'not for another order');
    ok(!$kit->tokens()->isValid($order, strtoupper($token)), 'exact match');
    ok(!$kit->tokens()->isValid($order, null), 'missing');
    \Magento\Framework\App\DeploymentConfig::$values = [];
    eq('', $kit->tokens()->create($order), 'no key: no token');
    ok(!$kit->tokens()->isValid($order, $token), 'no key: never valid');
});

test('admin Test connection: typed key, saved key, scope and messages', function (): void {
    $kit = new TestKit();
    $run = static function (array $params) use ($kit): array {
        $request = new HttpRequest();
        $request->params = $params;
        $controller = new \Payvify\Payment\Controller\Adminhtml\System\TestConnection(
            new \Magento\Backend\App\Action\Context($request),
            new JsonFactory(),
            $kit->config(),
            new SettingsValidator(),
            $kit->client(),
            $kit->logger()
        );

        return (array) $controller->execute()->data;
    };
    eq('Payvify_Payment::config', \Payvify\Payment\Controller\Adminhtml\System\TestConnection::ADMIN_RESOURCE, 'ACL resource');
    CurlFactory::$responder = answer(400, ['error' => 'Validation failed']);
    eq(['ok' => true, 'message' => 'Connected. Payvify accepted the API key.'], $run(['api_key' => '******']), 'saved key');
    $typed = 'pvf_live_' . str_repeat('fe', 24);
    $run(['api_key' => ' ' . $typed . ' ', 'api_base' => 'https://payvify.io/']);
    eq($typed, end(Curl::$requests)['headers']['X-Payvify-Key'], 'typed key used');
    $count = count(Curl::$requests);
    $bad = $run(['api_key' => 'pvf_live_nope']);
    eq(false, $bad['ok'], 'malformed key');
    has($bad['message'], 'must be pvf_live_ followed by 48 characters', 'format message');
    eq($count, count(Curl::$requests), 'no request for a malformed key');
    has($run(['api_key' => '', 'api_base' => 'http://payvify.io'])['message'], 'must be an https address', 'bad URL');
    CurlFactory::$responder = answer(401, ['error' => 'Invalid API key.']);
    has($run([])['message'], 'Payvify did not accept this API key.', '401');
    CurlFactory::$responder = answer(403, ['error' => 'Suspended']);
    has($run([])['message'], 'account is suspended', '403');
    CurlFactory::$responder = static function (): array {
        return [0, ''];
    };
    has($run([])['message'], 'Payvify could not be reached (Could not resolve host: test)', 'unreachable');
    $kit->set(['api_key' => ''], null);
    $kit->scope->websites[3] = ['payment/payvify/api_key' => $kit->encryptor->encrypt($typed)];
    CurlFactory::$responder = answer(400, []);
    eq(true, $run(['website' => '3'])['ok'], 'website scope key');
    has($run([])['message'], 'No API key is saved for this scope.', 'default scope has none');
});

// ---------------------------------------------------------------------------
// Configuration backend models, gateway command, blocks
// ---------------------------------------------------------------------------

test('settings save: malformed key or secret refused, unchanged kept, URL and coins checked', function (): void {
    $key = new \Payvify\Payment\Model\Config\Backend\ApiKey();
    $key->setValue(' ' . TestKit::API_KEY . ' ');
    $key->beforeSave();
    eq('0:3:' . base64_encode(TestKit::API_KEY), $key->getValue(), 'trimmed, then encrypted');
    $key->setValue('******');
    $key->beforeSave();
    eq(['******', false], [$key->getValue(), $key->isSaveAllowed()], 'asterisks keep the saved key');
    $key->setValue('pvf_live_123');
    $e = throws(static function () use ($key): void {
        $key->beforeSave();
    }, LocalizedException::class, 'malformed key');
    has($e->getMessage(), 'Dashboard > Developers', 'says where to copy it');
    $secret = new \Payvify\Payment\Model\Config\Backend\WebhookSecret();
    $secret->setValue('whsec_bad');
    throws(static function () use ($secret): void {
        $secret->beforeSave();
    }, LocalizedException::class, 'malformed secret');
    $secret->setValue(TestKit::SECRET);
    $secret->beforeSave();
    ok(strpos((string) $secret->getValue(), '0:3:') === 0, 'secret encrypted');
    $base = new \Payvify\Payment\Model\Config\Backend\ApiBase();
    $base->setValue(' https://payvify.io/ ');
    $base->beforeSave();
    eq('https://payvify.io', $base->getValue(), 'normalised');
    $base->setValue('');
    $base->beforeSave();
    eq('https://payvify.io', $base->getValue(), 'default');
    $base->setValue('http://payvify.io');
    throws(static function () use ($base): void {
        $base->beforeSave();
    }, LocalizedException::class, 'http refused');
    $coins = new \Payvify\Payment\Model\Config\Backend\Coins();
    $coins->setValue('');
    $coins->beforeSave();
    eq('customer_choice', $coins->getValue(), 'empty: customer choice');
    $coins->setValue('base_sepolia:USDC');
    throws(static function () use ($coins): void {
        $coins->beforeSave();
    }, LocalizedException::class, 'not a choice');
    $title = new \Payvify\Payment\Model\Config\Backend\PlainText(['field' => 'title']);
    $title->setValue('  ');
    $title->beforeSave();
    eq('Pay with crypto', $title->getValue(), 'empty title: default');
    $description = new \Payvify\Payment\Model\Config\Backend\PlainText(['path' => 'payment/payvify/description']);
    $description->setValue('<script>x</script>Pay in crypto');
    $description->beforeSave();
    eq('xPay in crypto', $description->getValue(), 'tags stripped');
});

test('initialize command: the order is left in Pending Payment and the order email waits', function (): void {
    $kit = new TestKit();
    $order = $kit->orderLock()->load($kit->order(['state' => 'new', 'status' => 'pending']));
    $paymentDataObject = new class($order) implements \Magento\Payment\Gateway\Data\PaymentDataObjectInterface {
        /** @var \Magento\Sales\Model\Order */
        private $order;

        public function __construct(\Magento\Sales\Model\Order $order)
        {
            $this->order = $order;
        }

        public function getOrder()
        {
            $storeId = (int) $this->order->getStoreId();

            return new class($storeId) implements \Magento\Payment\Gateway\Data\OrderAdapterInterface {
                /** @var int */
                private $storeId;

                public function __construct(int $storeId)
                {
                    $this->storeId = $storeId;
                }

                public function getStoreId()
                {
                    return $this->storeId;
                }
            };
        }

        public function getPayment()
        {
            return $this->order->getPayment();
        }
    };
    $config = new class($kit->scope) implements \Magento\Payment\Gateway\ConfigInterface {
        /** @var StubScopeConfig */
        private $scope;

        public function __construct(StubScopeConfig $scope)
        {
            $this->scope = $scope;
        }

        public function getValue($field, $storeId = null)
        {
            return $this->scope->getValue('payment/payvify/' . $field, 'store', $storeId);
        }

        public function setMethodCode($methodCode)
        {
        }

        public function setPathPattern($pathPattern)
        {
        }
    };
    $state = new DataObject();
    $command = new \Payvify\Payment\Gateway\Command\InitializeCommand($config);
    eq(null, $command->execute(['payment' => $paymentDataObject, 'paymentAction' => 'order', 'stateObject' => $state]), 'returns nothing');
    eq(['pending_payment', 'pending_payment', false], [$state->getData('state'), $state->getData('status'), $state->getData('is_notified')], 'state object');
    eq(false, $order->getData('can_send_new_email_flag'), 'order email held back');
    $kit->set(['order_status' => 'awaiting_crypto']);
    $state = new DataObject();
    $command->execute(['payment' => $paymentDataObject, 'stateObject' => $state]);
    eq('awaiting_crypto', $state->getData('status'), 'custom status from the settings');
    throws(static function () use ($command): void {
        $command->execute([]);
    }, \InvalidArgumentException::class, 'state object required');
});

test('blocks: payment info (admin and storefront), webhook address and the Test connection button', function (): void {
    $kit = new TestKit();
    $id = $kit->order([], [INV => []]);
    $kit->webhook(TestKit::body());
    $payment = $kit->orderLock()->load($id)->getPayment();
    $admin = (new \Payvify\Payment\Block\Info($payment, false))->getSpecificInformation();
    eq('Paid', $admin['Payvify status'] ?? null, 'status');
    eq('25.00 USDC on Base', $admin['Paid with'] ?? null, 'paid with');
    eq('0x' . str_repeat('ab', 32), $admin['Transaction'] ?? null, 'transaction');
    eq(INV, $admin['Payvify invoice'] ?? null, 'invoice (admin)');
    eq('25.00 USD', $admin['Invoice amount'] ?? null, 'amount (admin)');
    $front = (new \Payvify\Payment\Block\Info($payment, true))->getSpecificInformation();
    ok(!isset($front['Payvify invoice']) && isset($front['Paid with']), 'storefront: no internal rows');

    $request = new HttpRequest();
    $context = new \Magento\Backend\Block\Template\Context($request, $kit->stores);
    $element = new \Magento\Framework\Data\Form\Element\AbstractElement(['html_id' => 'payment_payvify_webhook_url', 'scope' => 'x', 'can_use_website_value' => 1]);
    $html = (new \Payvify\Payment\Block\Adminhtml\System\Config\WebhookUrl($context, $kit->config()))->render($element);
    has($html, '>https://shop.example/payvify/webhook</code>', 'webhook address');
    lacks($html, 'not https', 'https store');
    ok(!$element->hasData('scope') && !$element->hasData('can_use_website_value'), 'no scope checkbox');
    $kit->stores->stores[1]->setData('base_url', 'http://shop.example/"><script>');
    $html = (new \Payvify\Payment\Block\Adminhtml\System\Config\WebhookUrl($context, $kit->config()))->render($element);
    has($html, 'This address is not https.', 'http warning');
    lacks($html, '<script>', 'escaped');

    $request->params = ['store' => '2'];
    $button = (new \Payvify\Payment\Block\Adminhtml\System\Config\TestConnection($context))->render(new \Magento\Framework\Data\Form\Element\AbstractElement(['html_id' => 'payment_payvify_test_connection']));
    has($button, 'data-mage-init="{&quot;Payvify_Payment/js/test-connection&quot;:', 'component');
    has($button, 'payvify/system/testConnection/store/2', 'URL with the store scope');
    has($button, '>Test connection</span>', 'label');
    has($button, 'aria-live="polite"', 'result announced');
});

test('coins source and checkout config: 23 choices, description and redirect address', function (): void {
    $kit = new TestKit();
    $options = (new \Payvify\Payment\Model\Config\Source\Coins(new \Payvify\Payment\Model\Rails()))->toOptionArray();
    eq(23, count($options), '23 choices');
    eq('customer_choice', $options[0]['value'], 'default first');
    eq('USDC on Base', (string) $options[1]['label'], 'label');
    $provider = new \Payvify\Payment\Model\Ui\ConfigProvider($kit->config(), $kit->stores);
    eq(['payment' => ['payvify' => ['description' => SettingsValidator::DEFAULT_DESCRIPTION, 'redirectUrl' => 'https://shop.example/payvify/redirect']]], $provider->getConfig(), 'checkout config');
});
