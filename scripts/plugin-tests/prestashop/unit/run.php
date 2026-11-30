<?php
/**
 * Unit tests for the Payvify PrestaShop module classes, with stubs instead of
 * PrestaShop. Runs on PHP 7.2 and 8.3 (see ../README.md):
 *
 *   docker run --rm -v "<repo>/plugins/prestashop/package/payvify:/module:ro" \
 *     -v "<repo>/scripts/plugin-tests/prestashop:/tests:ro" php:8.3-cli php /tests/unit/run.php
 */
error_reporting(E_ALL);
ini_set('display_errors', '1');
set_error_handler(function ($severity, $message, $file, $line) {
    throw new ErrorException($message, 0, $severity, $file, $line);
});

$moduleDir = getenv('PAYVIFY_MODULE_DIR') ?: '/module';
require __DIR__ . '/stubs.php';
foreach (array('PayvifyRails', 'PayvifySettings', 'PayvifyWebhookVerifier', 'PayvifyAmount', 'PayvifyApiClient', 'PayvifyLogger', 'PayvifyOrderStore', 'PayvifyShop', 'PayvifyPaymentProcessor', 'PayvifyCheckout') as $class) {
    require $moduleDir . '/classes/' . $class . '.php';
}

const KEY = 'pvf_live_0123456789abcdef0123456789abcdef0123456789abcdef';
const SECRET = 'whsec_fedcba9876543210fedcba9876543210fedcba9876543210';
const AWAITING = 14;
const PAID = 2;
const CANCELED = 6;
const TX = '0xabababababababababababababababababababababababababababababababab';

$tests = array();

function test($name, $fn)
{
    global $tests;
    $tests[] = array($name, $fn);
}

function ok($condition, $message)
{
    if (!$condition) {
        throw new Exception('assertion failed: ' . $message);
    }
}

function eq($expected, $actual, $message)
{
    if ($expected !== $actual) {
        throw new Exception($message . ': expected ' . var_export($expected, true) . ', got ' . var_export($actual, true));
    }
}

function world()
{
    Configuration::$values = array('PS_OS_PAYMENT' => PAID, 'PS_LANG_DEFAULT' => 1, 'PS_CURRENCY_DEFAULT' => 1);
    OrderState::$states = array(
        AWAITING => array('paid' => false, 'name' => 'Awaiting Payvify payment'),
        PAID => array('paid' => true, 'name' => 'Payment accepted'),
        CANCELED => array('paid' => false, 'name' => 'Canceled'),
    );
    Order::$orders = array();
    Message::$added = array();
    Db::$executed = array();
    Currency::$currencies = array(
        1 => array('iso' => 'EUR', 'rate' => 1.0),
        2 => array('iso' => 'USD', 'rate' => 1.093004),
        3 => array('iso' => 'GBP', 'rate' => 0.85),
        4 => array('iso' => 'JPY', 'rate' => 0.0),
    );
    $w = new stdClass();
    $w->now = 1796000000;
    $w->logs = array();
    $w->store = new PayvifyMemoryStore();
    $w->shop = new PayvifyShop(AWAITING);
    $w->logger = new PayvifyLogger(true, function ($severity, $line) use ($w) {
        $w->logs[] = $severity . ' ' . $line;
    });
    $w->api = new FakeApi();
    $w->api->responder = function () {
        return array('status' => 500, 'body' => '{"error":"no responder"}', 'error' => '');
    };
    $w->client = new PayvifyApiClient('https://payvify.io', KEY, 'Payvify-PrestaShop/1.0.0', $w->api);
    $clock = function () use ($w) {
        return $w->now;
    };
    $w->processor = new PayvifyPaymentProcessor(SECRET, 'https://payvify.io', $w->store, $w->shop, $w->logger, $w->client, $clock);
    $w->checkout = new PayvifyCheckout(new FakeUrls(), PayvifyRails::CUSTOMER_CHOICE, 'https://payvify.io', $w->store, $w->shop, $w->client, $w->processor, $w->logger, $clock);

    return $w;
}

function makeOrder($id, array $fields = array())
{
    return Order::create(array_merge(array(
        'id' => $id,
        'id_cart' => 100 + $id,
        'reference' => 'REF' . $id,
        'current_state' => AWAITING,
        'total_paid_tax_incl' => 49.9,
        'id_currency' => 2,
    ), $fields));
}

function makeInvoice($w, $idOrder, $invoiceId, array $fields = array())
{
    $w->store->insertInvoice(array_merge(array(
        'id_order' => $idOrder,
        'id_cart' => 100 + $idOrder,
        'id_shop' => 1,
        'order_reference' => 'REF' . $idOrder,
        'invoice_id' => $invoiceId,
        'payment_url' => 'https://payvify.io/pay/' . $invoiceId,
        'expires_at' => gmdate('Y-m-d H:i:s', $w->now + 1800),
        'amount' => 49.9,
        'amount_currency' => 'USD',
        'order_currency' => 'USD',
        'order_total' => 49.9,
        'rate' => 1.0,
        'status' => 'pending',
        'created_at' => gmdate('Y-m-d H:i:s', $w->now - 60),
    ), $fields));
}

function paidBody($idOrder, $invoiceId, array $extra = array())
{
    return array_merge(array(
        'event' => 'invoice.paid',
        'invoice_id' => $invoiceId,
        'order_id' => (string) $idOrder,
        'status' => 'paid',
        'base_amount' => 49.9,
        'amount_currency' => 'USD',
        'requested_amount' => 49.9,
        'pay_amount' => '49.90',
        'currency' => 'USDC',
        'network' => 'base',
        'tx_hash' => TX,
    ), $extra);
}

function webhook($w, array $body, $secret = SECRET, $timestamp = null)
{
    if (!array_key_exists('timestamp', $body)) {
        $body['timestamp'] = gmdate('Y-m-d\TH:i:s.000\Z', $timestamp === null ? $w->now : $timestamp);
    }
    $raw = json_encode($body);

    return $w->processor->handleWebhook('POST', $raw, 'sha256=' . hash_hmac('sha256', $raw, $secret));
}

function notesOf($w, $idOrder)
{
    $out = array();
    foreach ($w->store->notesForOrder($idOrder) as $note) {
        $out[] = $note['kind'] . ': ' . $note['message'];
    }

    return $out;
}

function stored($id)
{
    return Order::$orders[$id];
}

// ------------------------------------------------------------------ signature and freshness

test('signature: a correctly signed webhook is accepted', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq(200, $r[0], 'status');
    eq('paid', $r[1]['result'], 'result');
});

test('signature: wrong secret, tampered body, missing or empty header are refused with 401', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001'), 'whsec_' . str_repeat('0', 48));
    eq(401, $r[0], 'wrong secret');
    $raw = json_encode(paidBody(1, 'inv_00000000000000000001') + array('timestamp' => gmdate('c', $w->now)));
    $sig = 'sha256=' . hash_hmac('sha256', $raw, SECRET);
    eq(401, $w->processor->handleWebhook('POST', str_replace('49.9', '1.0', $raw), $sig)[0], 'tampered body');
    eq(401, $w->processor->handleWebhook('POST', $raw, null)[0], 'missing header');
    eq(401, $w->processor->handleWebhook('POST', $raw, '')[0], 'empty header');
    eq(401, $w->processor->handleWebhook('POST', $raw, hash_hmac('sha256', $raw, SECRET))[0], 'no sha256= prefix');
    eq(AWAITING, stored(1)->current_state, 'order untouched by refused webhooks');
    eq(0, count(notesOf($w, 1)), 'no note from refused webhooks');
    eq(200, $w->processor->handleWebhook('POST', $raw, strtoupper($sig))[0], 'uppercase hex is the same signature');
});

test('signature: checked before anything else (no secret configured, wrong method)', function () {
    $w = world();
    $noSecret = new PayvifyPaymentProcessor('', 'https://payvify.io', $w->store, $w->shop, $w->logger);
    eq(401, $noSecret->handleWebhook('POST', '{}', 'sha256=00')[0], 'no secret');
    eq(405, $w->processor->handleWebhook('GET', '', null)[0], 'GET');
    $check = PayvifyWebhookVerifier::verify('POST', 'not json', 'sha256=' . hash_hmac('sha256', 'not json', SECRET), SECRET, $w->now);
    eq(400, $check['status'], 'malformed JSON after a valid signature');
});

test('freshness: missing, invalid, stale (past and future) timestamps are refused with 400', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    eq(400, webhook($w, paidBody(1, 'inv_00000000000000000001') + array('timestamp' => null))[0], 'null timestamp');
    eq(400, webhook($w, paidBody(1, 'inv_00000000000000000001') + array('timestamp' => 'yesterday'))[0], 'garbage');
    eq(400, webhook($w, paidBody(1, 'inv_00000000000000000001'), SECRET, $w->now - 16 * 60)[0], '16 minutes old');
    eq(400, webhook($w, paidBody(1, 'inv_00000000000000000001'), SECRET, $w->now + 16 * 60)[0], '16 minutes ahead');
    eq(AWAITING, stored(1)->current_state, 'still awaiting');
    eq(200, webhook($w, paidBody(1, 'inv_00000000000000000001'), SECRET, $w->now - 14 * 60)[0], '14 minutes old is fine');
});

test('timestamps: ISO 8601 with fractions and offsets parse on this PHP version', function () {
    eq(gmmktime(10, 15, 0, 11, 30, 2026), PayvifyWebhookVerifier::parseTimestamp('2026-11-30T10:15:00.123Z'), 'Z with ms');
    eq(gmmktime(10, 15, 0, 11, 30, 2026), PayvifyWebhookVerifier::parseTimestamp('2026-11-30T12:15:00+02:00'), 'offset');
    eq(null, PayvifyWebhookVerifier::parseTimestamp('1796000000'), 'unix number refused');
});

// ------------------------------------------------------------------ order matching

test('invoice id mismatch: an invoice of another order or an unknown invoice is refused with 400', function () {
    $w = world();
    makeOrder(1);
    makeOrder(2);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    makeInvoice($w, 2, 'inv_00000000000000000002');
    eq(400, webhook($w, paidBody(1, 'inv_00000000000000000002'))[0], 'invoice of order 2 sent for order 1');
    eq(400, webhook($w, paidBody(1, 'inv_99999999999999999999'))[0], 'unknown invoice');
    eq(404, webhook($w, paidBody(77, 'inv_00000000000000000001'))[0], 'unknown order');
    eq(404, webhook($w, paidBody('ABC', 'inv_00000000000000000001'))[0], 'non-numeric order id');
    eq(AWAITING, stored(1)->current_state, 'order 1 untouched');
    eq(AWAITING, stored(2)->current_state, 'order 2 untouched');
});

// ------------------------------------------------------------------ paid

test('paid: the order is marked paid exactly once; a second webhook is a no-op', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $first = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq('paid', $first[1]['result'], 'first');
    eq(PAID, stored(1)->current_state, 'state');
    eq(array(AWAITING, PAID), stored(1)->history, 'history');
    eq(1, count(stored(1)->payments), 'one payment');
    eq(TX, stored(1)->payments[0]->transaction_id, 'transaction id on the payment');
    $second = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq(200, $second[0], 'second status');
    eq('already_paid', $second[1]['result'], 'second result');
    eq(array(AWAITING, PAID), stored(1)->history, 'history unchanged');
    eq(1, count(stored(1)->payments), 'still one payment');
    $notes = notesOf($w, 1);
    eq(1, count($notes), 'one note');
    eq('info: Payvify payment confirmed: 49.90 USDC on Base. Transaction: ' . TX, $notes[0], 'note text');
    eq(1, count(Message::$added), 'private order message on 1.7.8-style orders');
    ok(empty($w->store->locks), 'locks released');
});

test('paid: a status check after the webhook does not pay twice', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    webhook($w, paidBody(1, 'inv_00000000000000000001'));
    $w->api->responder = function () {
        return array('status' => 200, 'body' => json_encode(paidBody(1, 'inv_00000000000000000001')), 'error' => '');
    };
    eq('none', $w->processor->checkOrder(1), 'a paid invoice is not checked again');
    $row = $w->store->findByInvoiceId('inv_00000000000000000001');
    eq('already_paid', $w->processor->checkInvoice($row), 'explicit check');
    eq(array(AWAITING, PAID), stored(1)->history, 'history unchanged');
});

test('paid: split orders of one cart are all marked paid; the amount is their sum', function () {
    $w = world();
    makeOrder(1, array('reference' => 'SPLIT', 'id_cart' => 500, 'total_paid_tax_incl' => 30.0));
    makeOrder(2, array('reference' => 'SPLIT', 'id_cart' => 500, 'total_paid_tax_incl' => 19.9));
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq('paid', $r[1]['result'], 'result');
    eq(PAID, stored(1)->current_state, 'first order');
    eq(PAID, stored(2)->current_state, 'second order');
});

test('paid: when the status change throws, the claim is undone so a retry applies it', function () {
    $w = world();
    makeOrder(1, array('failOnStateChange' => true));
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq(500, $r[0], 'error answer so Payvify retries');
    eq('pending', $w->store->findByInvoiceId('inv_00000000000000000001')['status'], 'claim undone');
    Order::$orders[1]->failOnStateChange = false;
    eq('paid', webhook($w, paidBody(1, 'inv_00000000000000000001'))[1]['result'], 'retry succeeds');
    eq(PAID, stored(1)->current_state, 'paid after retry');
});

// ------------------------------------------------------------------ amount checks

test('amount mismatch: only a review note, the order is not changed, answer 200', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001', array('requested_amount' => 48.9, 'base_amount' => 48.9)));
    eq(200, $r[0], 'status');
    eq('amount_mismatch', $r[1]['result'], 'result');
    eq(AWAITING, stored(1)->current_state, 'not paid');
    eq('review', $w->store->findByInvoiceId('inv_00000000000000000001')['status'], 'row in review');
    $notes = notesOf($w, 1);
    eq(1, count($notes), 'one note');
    ok(strpos($notes[0], 'review: Payvify reported a payment that does not match this order') === 0, 'review note: ' . $notes[0]);
    ok(strpos($notes[0], '48.90 USD') !== false && strpos($notes[0], '49.90 USD') !== false, 'both amounts in the note');
    eq('needs_review', webhook($w, paidBody(1, 'inv_00000000000000000001'))[1]['result'], 'later webhooks change nothing');
    eq(1, count(notesOf($w, 1)), 'no duplicate note');
    eq(AWAITING, stored(1)->current_state, 'still not paid');
});

test('amount: a tampered base_amount on a USD invoice is caught even when requested_amount matches', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    eq('amount_mismatch', webhook($w, paidBody(1, 'inv_00000000000000000001', array('base_amount' => 48.9)))[1]['result'], 'result');
    eq(AWAITING, stored(1)->current_state, 'not paid');
});

test('amount: tolerance is 0.01', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    eq('paid', webhook($w, paidBody(1, 'inv_00000000000000000001', array('requested_amount' => 49.91, 'base_amount' => 49.89)))[1]['result'], '1 cent off is fine');
    ok(PayvifyAmount::matches(10.0, 10.01), '0.01');
    ok(!PayvifyAmount::matches(10.0, 10.02), '0.02');
    ok(PayvifyAmount::matches('49.90', 49.9), 'string and float');
});

test('amount: EUR invoices compare requested_amount in EUR; the currency must match', function () {
    $w = world();
    makeOrder(1, array('id_currency' => 1, 'total_paid_tax_incl' => 20.0));
    makeInvoice($w, 1, 'inv_00000000000000000001', array('amount' => 20.0, 'amount_currency' => 'EUR', 'order_currency' => 'EUR', 'order_total' => 20.0));
    $eurPaid = paidBody(1, 'inv_00000000000000000001', array('amount_currency' => 'EUR', 'requested_amount' => 20.0, 'base_amount' => 21.86, 'pay_amount' => '20.00', 'currency' => 'EURC', 'network' => 'solana'));
    eq('paid', webhook($w, $eurPaid)[1]['result'], 'EUR paid with a different USD base');
    $w2 = world();
    makeOrder(1, array('id_currency' => 1, 'total_paid_tax_incl' => 20.0));
    makeInvoice($w2, 1, 'inv_00000000000000000001', array('amount' => 20.0, 'amount_currency' => 'EUR', 'order_currency' => 'EUR', 'order_total' => 20.0));
    eq('amount_mismatch', webhook($w2, paidBody(1, 'inv_00000000000000000001', array('amount_currency' => 'USD', 'requested_amount' => 20.0, 'base_amount' => 20.0)))[1]['result'], 'currency differs');
    $w3 = world();
    makeOrder(1, array('id_currency' => 1, 'total_paid_tax_incl' => 20.0));
    makeInvoice($w3, 1, 'inv_00000000000000000001', array('amount' => 20.0, 'amount_currency' => 'EUR', 'order_currency' => 'EUR', 'order_total' => 20.0));
    $noRequested = paidBody(1, 'inv_00000000000000000001', array('base_amount' => 21.86));
    unset($noRequested['requested_amount'], $noRequested['amount_currency']);
    eq('amount_mismatch', webhook($w3, $noRequested)[1]['result'], 'only a USD value for an EUR invoice goes to review');
});

test('amount: without requested_amount a USD invoice is checked with base_amount', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $body = paidBody(1, 'inv_00000000000000000001');
    unset($body['requested_amount'], $body['amount_currency']);
    eq('paid', webhook($w, $body)[1]['result'], 'base_amount matches');
});

test('amount: a converted (GBP) order is checked in USD with the stored rate, even if rates change later', function () {
    $w = world();
    $rate = 1.093004 / 0.85;
    makeOrder(1, array('id_currency' => 3, 'total_paid_tax_incl' => 25.0));
    makeInvoice($w, 1, 'inv_00000000000000000001', array('amount' => round(25 * $rate, 2), 'amount_currency' => 'USD', 'order_currency' => 'GBP', 'order_total' => 25.0, 'rate' => $rate));
    Currency::$currencies[3]['rate'] = 0.5;
    $usd = round(25 * $rate, 2);
    eq('paid', webhook($w, paidBody(1, 'inv_00000000000000000001', array('requested_amount' => $usd, 'base_amount' => $usd)))[1]['result'], 'paid at the stored rate');
});

test('amount: the order total changed after the invoice was made goes to review', function () {
    $w = world();
    makeOrder(1, array('total_paid_tax_incl' => 59.9));
    makeInvoice($w, 1, 'inv_00000000000000000001');
    eq('amount_mismatch', webhook($w, paidBody(1, 'inv_00000000000000000001'))[1]['result'], 'merchant edited the order');
});

// ------------------------------------------------------------------ order state guard

test('paid for a cancelled order: review note, order stays cancelled', function () {
    $w = world();
    makeOrder(1, array('current_state' => CANCELED));
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq(200, $r[0], 'status');
    eq('order_not_awaiting', $r[1]['result'], 'result');
    eq(CANCELED, stored(1)->current_state, 'still cancelled');
    $notes = notesOf($w, 1);
    ok(strpos($notes[0], 'review: Payvify confirmed a payment') === 0 && strpos($notes[0], '"Canceled"') !== false, $notes[0]);
});

test('paid for an order already marked paid by hand: info note, no second status change', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    Order::$orders[1]->setCurrentState(PAID);
    $r = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq('already_paid', $r[1]['result'], 'result');
    eq(array(AWAITING, PAID), stored(1)->history, 'no second change');
    ok(strpos(notesOf($w, 1)[0], 'info: Payvify confirmed the payment of inv_00000000000000000001') === 0, notesOf($w, 1)[0]);
});

test('a second paid invoice of the same order goes to review (double payment)', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('status' => 'expired'));
    makeInvoice($w, 1, 'inv_00000000000000000002');
    eq('paid', webhook($w, paidBody(1, 'inv_00000000000000000002'))[1]['result'], 'second invoice pays');
    $late = webhook($w, paidBody(1, 'inv_00000000000000000001'));
    eq('already_paid', $late[1]['result'], 'late payment of the first invoice');
    eq('review', $w->store->findByInvoiceId('inv_00000000000000000001')['status'], 'flagged');
    ok(strpos(implode(' | ', notesOf($w, 1)), 'second payment') !== false, 'review note about the second payment');
    eq(array(AWAITING, PAID), stored(1)->history, 'paid once');
});

// ------------------------------------------------------------------ other statuses

test('expired: note once, order stays awaiting; pending and confirming add no note', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $confirming = webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'confirming', 'tx_hash' => TX, 'network' => 'bitcoin', 'currency' => 'BTC'));
    eq(200, $confirming[0], 'confirming status');
    eq('confirming', $w->store->findByInvoiceId('inv_00000000000000000001')['status'], 'row confirming');
    eq(0, count(notesOf($w, 1)), 'no note for confirming');
    $expired = webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'expired'));
    eq('expired', $expired[1]['result'], 'expired');
    eq(AWAITING, stored(1)->current_state, 'still awaiting');
    $notes = notesOf($w, 1);
    eq(1, count($notes), 'one note');
    ok(strpos($notes[0], 'info: Payvify invoice expired without payment') === 0, $notes[0]);
    webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'expired'));
    eq(1, count(notesOf($w, 1)), 'no second expiry note');
    $pending = webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'pending'));
    eq(200, $pending[0], 'pending');
    eq(1, count(notesOf($w, 1)), 'no note for pending');
    eq('ignored', webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'refunded'))[1]['result'], 'unknown status ignored');
});

test('a stale expired or pending report cannot undo a paid invoice written meanwhile', function () {
    $w = world();
    $store = new StaleReadStore();
    $processor = new PayvifyPaymentProcessor(SECRET, 'https://payvify.io', $store, $w->shop, $w->logger, $w->client, function () use ($w) {
        return $w->now;
    });
    $w->processor = $processor;
    makeOrder(1);
    makeInvoice((object) array('store' => $store, 'now' => $w->now), 1, 'inv_00000000000000000001');
    $store->staleRows['inv_00000000000000000001'] = $store->findByInvoiceId('inv_00000000000000000001');
    $store->rows['inv_00000000000000000001']['status'] = 'paid';
    $store->rows['inv_00000000000000000001']['tx_hash'] = TX;
    webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'expired'));
    webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'pending'));
    eq('paid', $store->rows['inv_00000000000000000001']['status'], 'still paid');
    eq(TX, $store->rows['inv_00000000000000000001']['tx_hash'], 'hash kept');
});

test('a report without payment fields keeps the network and hash already stored', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('status' => 'confirming', 'tx_hash' => TX, 'network' => 'bitcoin', 'pay_currency' => 'BTC'));
    webhook($w, array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'confirming', 'tx_hash' => null, 'network' => null));
    $row = $w->store->findByInvoiceId('inv_00000000000000000001');
    eq(TX, $row['tx_hash'], 'hash kept');
    eq('bitcoin', $row['network'], 'network kept');
    eq('BTC', $row['pay_currency'], 'coin kept');
});

test('checkOrder makes at most the number of requests asked for', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('status' => 'expired'));
    makeInvoice($w, 1, 'inv_00000000000000000002', array('status' => 'expired'));
    makeInvoice($w, 1, 'inv_00000000000000000003');
    $w->api->responder = function () {
        return array('status' => 503, 'body' => '{"error":"busy"}', 'error' => '');
    };
    $w->processor->checkOrder(1, 5, 0, 1);
    eq(1, count($w->api->requests), 'one request');
    eq(true, substr($w->api->requests[0]['url'], -24) === 'inv_00000000000000000003', 'the newest invoice first');
    $w->processor->checkOrder(1, 5, 0, 3);
    eq(4, count($w->api->requests), 'three more');
});

test('expired then paid within the grace period: the order is paid', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('status' => 'expired'));
    eq('paid', webhook($w, paidBody(1, 'inv_00000000000000000001'))[1]['result'], 'late settlement');
    eq(PAID, stored(1)->current_state, 'paid');
});

// ------------------------------------------------------------------ currency conversion

test('currency: USD and EUR are sent as they are; other currencies convert to USD; no rate hides', function () {
    $usd = PayvifyAmount::invoiceAmount(49.899999, 'usd', null);
    eq(array('amount' => 49.9, 'amount_currency' => 'USD', 'rate' => 1.0, 'converted' => false), $usd, 'USD');
    $eur = PayvifyAmount::invoiceAmount(20, 'EUR', null);
    eq('EUR', $eur['amount_currency'], 'EUR');
    eq(20.0, $eur['amount'], 'EUR amount');
    $gbp = PayvifyAmount::invoiceAmount(25.0, 'GBP', 1.093004 / 0.85);
    eq('USD', $gbp['amount_currency'], 'GBP sent in USD');
    eq(32.15, $gbp['amount'], 'GBP converted');
    ok($gbp['converted'], 'converted flag');
    eq(null, PayvifyAmount::invoiceAmount(25.0, 'JPY', null), 'no rate');
    eq(null, PayvifyAmount::invoiceAmount(25.0, 'JPY', 0), 'zero rate');
    eq(null, PayvifyAmount::invoiceAmount(25.0, 'JPY', -1), 'negative rate');
});

test('currency: USD rate from PrestaShop conversion rates (relative to the default currency)', function () {
    ok(abs(PayvifyAmount::usdRate(0.85, 1.093004, false, false) - 1.285887) < 0.000001, 'GBP with EUR default');
    ok(abs(PayvifyAmount::usdRate(1.0, 1.093004, true, false) - 1.093004) < 0.000001, 'EUR is the default');
    ok(abs(PayvifyAmount::usdRate(150.0, 1.0, false, true) - 1 / 150) < 0.0000001, 'USD is the default');
    eq(null, PayvifyAmount::usdRate(0.0, 1.0, false, false), 'missing rate');
    $w = world();
    ok(abs($w->shop->usdRate(3, 1) - 1.093004 / 0.85) < 0.000001, 'shop rate for GBP');
    eq(1.0, $w->shop->usdRate(2, 1), 'USD itself');
    eq(null, $w->shop->usdRate(4, 1), 'JPY with a zero rate');
    unset(Currency::$currencies[2]);
    eq(null, $w->shop->usdRate(3, 1), 'no USD in the shop');
});

test('currency: rounding to cents is stable', function () {
    eq(10.01, PayvifyAmount::roundMoney(10.005), '10.005');
    eq(0.3, PayvifyAmount::roundMoney(0.1 + 0.2), '0.1 + 0.2');
    eq(1000, PayvifyAmount::toCents('10.00'), 'cents');
    eq('49.90', PayvifyAmount::format(49.9), 'format');
});

// ------------------------------------------------------------------ pairs

test('pairs: all 22 network/coin pairs parse; customer choice sends nothing', function () {
    $pairs = PayvifyRails::pairs();
    eq(22, count($pairs), 'count');
    $expected = array('base:USDC', 'base:USDT', 'base:EURC', 'base:ETH', 'polygon:USDC', 'polygon:USDT', 'polygon:POL', 'arbitrum:USDC', 'arbitrum:USDT', 'arbitrum:ETH',
        'bsc:USDC', 'bsc:USDT', 'bsc:BNB', 'solana:USDC', 'solana:USDT', 'solana:EURC', 'solana:SOL', 'bitcoin:BTC', 'litecoin:LTC', 'dogecoin:DOGE', 'tron:USDT', 'tron:TRX');
    eq($expected, array_keys($pairs), 'order and keys');
    foreach ($expected as $key) {
        $parsed = PayvifyRails::parse($key);
        eq($key, $parsed['network'] . ':' . $parsed['currency'], 'parse ' . $key);
        ok(PayvifyRails::isValidChoice($key), 'valid ' . $key);
    }
    eq(null, PayvifyRails::parse(PayvifyRails::CUSTOMER_CHOICE), 'customer choice');
    ok(PayvifyRails::isValidChoice(PayvifyRails::CUSTOMER_CHOICE), 'customer choice valid');
    eq(null, PayvifyRails::parse('base:BTC'), 'invalid pair');
    ok(!PayvifyRails::isValidChoice('base_sepolia:USDC'), 'no test network');
    ok(!PayvifyRails::isValidChoice(array('base:USDC')), 'not a string');
    eq('USDT on TRON (TRC-20)', $pairs['tron:USDT'], 'label');
    eq('https://tronscan.org/#/transaction/' . str_repeat('a', 64), PayvifyRails::explorerTxUrl('tron', str_repeat('a', 64)), 'tron explorer');
    eq('', PayvifyRails::explorerTxUrl('base', 'bad hash!'), 'bad hash');
});

// ------------------------------------------------------------------ settings validation

test('settings: key and secret formats; empty keeps the saved values', function () {
    $saved = array('api_key' => KEY, 'webhook_secret' => SECRET, 'api_base' => 'https://payvify.io', 'coins' => 'customer_choice');
    $r = PayvifySettings::validate(array('api_key' => '', 'webhook_secret' => '', 'api_base' => 'https://payvify.io/', 'coins' => 'tron:USDT', 'enabled' => '1'), $saved);
    eq(array(), $r['errors'], 'no errors');
    eq(KEY, $r['values']['api_key'], 'key kept');
    eq(SECRET, $r['values']['webhook_secret'], 'secret kept');
    eq('https://payvify.io', $r['values']['api_base'], 'trailing slash stripped');
    eq('tron:USDT', $r['values']['coins'], 'pair');
    eq(1, $r['values']['enabled'], 'enabled');
    eq(0, $r['values']['debug'], 'debug off by default');
    $bad = PayvifySettings::validate(array('api_key' => 'pvf_live_ABC', 'webhook_secret' => 'whsec_' . str_repeat('g', 48), 'api_base' => 'ftp://payvify.io', 'coins' => 'base:BTC'), $saved);
    eq(array('api_key_format', 'webhook_secret_format', 'api_base', 'coins'), $bad['errors'], 'all four errors');
    ok(PayvifySettings::isValidApiKey(KEY), 'key ok');
    ok(!PayvifySettings::isValidApiKey(strtoupper(KEY)), 'uppercase key refused');
    ok(!PayvifySettings::isValidApiKey(KEY . 'a'), 'too long');
    ok(PayvifySettings::isValidWebhookSecret(SECRET), 'secret ok');
    ok(!PayvifySettings::isValidWebhookSecret('whsec_' . str_repeat('a', 47)), 'too short');
});

test('settings: Payvify URL must be https (http only for local test hosts), no path or credentials', function () {
    eq('https://payvify.io', PayvifySettings::normalizeApiBase(' https://PAYVIFY.io/ '), 'normalised');
    eq('https://payvify.io:8443', PayvifySettings::normalizeApiBase('https://payvify.io:8443'), 'port');
    eq('http://localhost:4102', PayvifySettings::normalizeApiBase('http://localhost:4102'), 'localhost');
    eq('http://host.docker.internal:4102', PayvifySettings::normalizeApiBase('http://host.docker.internal:4102/'), 'docker host');
    eq(null, PayvifySettings::normalizeApiBase('http://payvify.io'), 'plain http');
    eq(null, PayvifySettings::normalizeApiBase('https://payvify.io/dashboard'), 'path');
    eq(null, PayvifySettings::normalizeApiBase('https://user:pw@payvify.io'), 'credentials');
    eq(null, PayvifySettings::normalizeApiBase('https://payvify.io?x=1'), 'query');
    eq(null, PayvifySettings::normalizeApiBase('payvify.io'), 'no scheme');
    eq(null, PayvifySettings::normalizeApiBase(''), 'empty');
    $r = PayvifySettings::validate(array('api_base' => ''), array());
    eq('https://payvify.io', $r['values']['api_base'], 'empty falls back to the default');
    ok(PayvifySettings::isAuthoritativeBase('https://payvify.io'), 'https authoritative');
    ok(!PayvifySettings::isAuthoritativeBase('http://payvify.io'), 'http not authoritative');
    ok(!PayvifySettings::isAuthoritativeBase('https://payvify.io/'), 'not normalised');
});

test('settings: titles and descriptions are plain text with defaults', function () {
    $r = PayvifySettings::validate(array('titles' => array(1 => '<b>Crypto</b>', 2 => '   '), 'descriptions' => array(1 => str_repeat('x', 1200))), array());
    eq('Crypto', $r['values']['titles'][1], 'tags stripped');
    eq(PayvifySettings::DEFAULT_TITLE, $r['values']['titles'][2], 'default title');
    eq(1000, strlen($r['values']['descriptions'][1]), 'description limited');
    eq('Pay with crypto', PayvifySettings::DEFAULT_TITLE, 'default title text');
});

// ------------------------------------------------------------------ checkout

function createdResponse($invoiceId, $status = 201, $orderId = '1', array $extra = array())
{
    return array('status' => $status, 'body' => json_encode(array_merge(array(
        'invoice_id' => $invoiceId,
        'order_id' => $orderId,
        'status' => 'pending',
        'payment_url' => 'https://payvify.io/pay/' . $invoiceId,
        'expires_at' => '2026-11-30T12:00:00.000Z',
    ), $extra)), 'error' => '');
}

test('checkout: creates the invoice with the documented request and stores it', function () {
    $w = world();
    makeOrder(1);
    $w->api->responder = function () {
        return createdResponse('inv_aaaaaaaaaaaaaaaaaaaa');
    };
    $r = $w->checkout->startForOrder(1);
    ok($r['ok'], 'ok');
    eq('https://payvify.io/pay/inv_aaaaaaaaaaaaaaaaaaaa', $r['url'], 'redirect target');
    $req = $w->api->requests[0];
    eq('POST', $req['method'], 'method');
    eq('https://payvify.io/api/v1/invoices', $req['url'], 'url');
    ok(in_array('X-Payvify-Key: ' . KEY, $req['headers'], true), 'key header');
    ok(in_array('User-Agent: Payvify-PrestaShop/1.0.0', $req['headers'], true), 'user agent');
    ok(in_array('Content-Type: application/json', $req['headers'], true), 'content type');
    eq(20, $req['timeout'], '20 s timeout');
    $body = json_decode($req['body'], true);
    eq(49.9, $body['amount'], 'amount');
    eq('USD', $body['amount_currency'], 'currency');
    eq('1', $body['order_id'], 'order id string');
    eq('Order #REF1 at My Shop', $body['description'], 'description');
    eq('https://shop.example/module/payvify/webhook', $body['callback_url'], 'callback');
    eq('https://shop.example/module/payvify/return?id_order=1&token=t', $body['success_url'], 'success url');
    eq(array('platform' => 'prestashop', 'platform_version' => '8.2.0', 'plugin_version' => '1.0.0', 'order_ref' => 'REF1', 'store_url' => 'https://shop.example/'), $body['metadata'], 'metadata');
    ok(!isset($body['network']) && !isset($body['currency']), 'customer choice sends no network/currency');
    ok(!isset($body['metadata']['replaces_invoice']), 'a first invoice replaces nothing');
    eq(array('info: Payvify invoice inv_aaaaaaaaaaaaaaaaaaaa created for 49.90 USD.'), notesOf($w, 1), 'created note');
    $row = $w->store->findByInvoiceId('inv_aaaaaaaaaaaaaaaaaaaa');
    eq('2026-11-30 12:00:00', $row['expires_at'], 'expiry stored in UTC');
    eq('pending', $row['status'], 'status');
});

test('checkout: an open invoice is reused, never a second one', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $r = $w->checkout->startForOrder(1);
    ok($r['ok'] && $r['reused'], 'reused');
    eq('https://payvify.io/pay/inv_00000000000000000001', $r['url'], 'same page');
    eq(0, count($w->api->requests), 'no API call');
    $w->store->update('inv_00000000000000000001', array('status' => 'confirming', 'expires_at' => gmdate('Y-m-d H:i:s', $w->now - 60)));
    $r2 = $w->checkout->startForOrder(1);
    ok($r2['ok'] && $r2['reused'], 'a confirming invoice is reused even after its expiry');
    eq(0, count($w->api->requests), 'still no API call');
});

test('checkout: an invoice about to expire is checked first, then a new one is created', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('expires_at' => gmdate('Y-m-d H:i:s', $w->now + 30)));
    $w->api->responder = function ($method, $url) {
        if ($method === 'GET') {
            return array('status' => 200, 'body' => json_encode(array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'expired')), 'error' => '');
        }

        return createdResponse('inv_bbbbbbbbbbbbbbbbbbbb');
    };
    $r = $w->checkout->startForOrder(1);
    ok($r['ok'] && !$r['reused'], 'new invoice');
    eq('inv_bbbbbbbbbbbbbbbbbbbb', $r['invoice_id'], 'id');
    eq('GET', $w->api->requests[0]['method'], 'status checked first');
    eq('expired', $w->store->findByInvoiceId('inv_00000000000000000001')['status'], 'old one expired');
    $body = json_decode($w->api->requests[1]['body'], true);
    eq('inv_00000000000000000001', $body['metadata']['replaces_invoice'], 'the request names the invoice it replaces, so Payvify cannot hand it back');
});

test('checkout: a last-moment payment found by the status check is not paid twice', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('expires_at' => gmdate('Y-m-d H:i:s', $w->now - 10)));
    $w->api->responder = function ($method) {
        if ($method === 'GET') {
            return array('status' => 200, 'body' => json_encode(paidBody(1, 'inv_00000000000000000001')), 'error' => '');
        }

        return createdResponse('inv_bbbbbbbbbbbbbbbbbbbb');
    };
    $r = $w->checkout->startForOrder(1);
    eq(false, $r['ok'], 'not ok');
    eq('paid', $r['error'], 'paid');
    eq(1, count($w->api->requests), 'no new invoice');
    eq(PAID, stored(1)->current_state, 'order paid by the check');
});

test('checkout: API failure is reported to the customer and logged with status and error', function () {
    $w = world();
    makeOrder(1);
    $w->api->responder = function () {
        return array('status' => 400, 'body' => json_encode(array('error' => 'Validation failed', 'issues' => array('amount' => array('Amount must be at least 0.1')))), 'error' => '');
    };
    $r = $w->checkout->startForOrder(1);
    eq(array('ok' => false, 'error' => 'api'), $r, 'result');
    $log = implode("\n", $w->logs);
    ok(strpos($log, 'Could not create the Payvify invoice for order 1 (REF1): HTTP 400: Validation failed (amount: Amount must be at least 0.1)') !== false, $log);
    ok(strpos($log, KEY) === false, 'key not logged');
    $w->api->responder = function () {
        return array('status' => 0, 'body' => '', 'error' => 'Connection timed out after 20001 milliseconds');
    };
    $w->checkout->startForOrder(1);
    ok(strpos(implode("\n", $w->logs), 'Payvify could not be reached (Connection timed out') !== false, 'timeout logged');
});

test('checkout: idempotent API answers (200 with the same invoice) are accepted once', function () {
    $w = world();
    makeOrder(1);
    $w->api->responder = function () {
        return createdResponse('inv_cccccccccccccccccccc', 200);
    };
    $r = $w->checkout->startForOrder(1);
    ok($r['ok'] && !$r['reused'], 'first');
    eq(1, count($w->store->listForOrder(1)), 'one row');
    eq(array('info: Payvify invoice inv_cccccccccccccccccccc (already open for this order, used again) for 49.90 USD.'), notesOf($w, 1), 'no "created" note for an invoice Payvify handed back');
});

test('checkout: a 200 handing back the stored invoice (an invoice about to expire) adds nothing', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('expires_at' => gmdate('Y-m-d H:i:s', $w->now + 60)));
    $w->api->responder = function ($method) {
        if ($method === 'GET') {
            return array('status' => 200, 'body' => json_encode(array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'pending')), 'error' => '');
        }

        return createdResponse('inv_00000000000000000001', 200);
    };
    $r = $w->checkout->startForOrder(1);
    ok($r['ok'] && $r['reused'], 'sent back to it');
    eq(1, count($w->store->listForOrder(1)), 'still one row');
    eq(array(), notesOf($w, 1), 'no note');
});

test('checkout: an answer for another order or another shop is never stored', function () {
    $w = world();
    makeOrder(1);
    $w->api->responder = function () {
        return createdResponse('inv_dddddddddddddddddddd', 200, '7');
    };
    eq('api', $w->checkout->startForOrder(1)['error'], 'another order');
    ok(strpos(implode("
", $w->logs), 'it is the invoice of order 7, not 1') !== false, implode("
", $w->logs));
    ok(strpos(implode("
", $w->logs), 'Each shop must use its own Payvify store and API key') !== false, 'what to do');
    $w->api->responder = function () {
        return createdResponse('inv_dddddddddddddddddddd', 200, '1', array('metadata' => array('platform' => 'prestashop', 'order_ref' => 'REF1', 'store_url' => 'https://other-shop.example/')));
    };
    eq('api', $w->checkout->startForOrder(1)['error'], 'another shop on the same key');
    $w->api->responder = function () {
        return createdResponse('inv_dddddddddddddddddddd', 201, '');
    };
    eq('api', $w->checkout->startForOrder(1)['error'], 'no order id in the answer');
    eq(0, count($w->store->listForOrder(1)), 'nothing stored');
    $w->api->responder = function () {
        return createdResponse('inv_dddddddddddddddddddd', 200, '1', array('metadata' => array('platform' => 'prestashop', 'order_ref' => 'REF1', 'store_url' => 'https://shop.example/')));
    };
    ok($w->checkout->startForOrder(1)['ok'], 'this shop and order: accepted');
});

test('checkout: refuses unsafe payment URLs and invoices of other orders', function () {
    $w = world();
    makeOrder(1);
    makeOrder(2);
    $w->api->responder = function () {
        return array('status' => 201, 'body' => json_encode(array('invoice_id' => 'inv_dddddddddddddddddddd', 'payment_url' => 'javascript:alert(1)')), 'error' => '');
    };
    eq('api', $w->checkout->startForOrder(1)['error'], 'javascript url');
    $w->api->responder = function () {
        return array('status' => 201, 'body' => json_encode(array('invoice_id' => 'inv_dddddddddddddddddddd', 'payment_url' => 'http://evil.example/pay')), 'error' => '');
    };
    eq('api', $w->checkout->startForOrder(1)['error'], 'plain http against an https API');
    makeInvoice($w, 2, 'inv_eeeeeeeeeeeeeeeeeeee', array('status' => 'expired'));
    $w->api->responder = function () {
        return createdResponse('inv_eeeeeeeeeeeeeeeeeeee');
    };
    eq('api', $w->checkout->startForOrder(1)['error'], 'invoice of order 2');
    ok($w->checkout->isSafePaymentUrl('https://payvify.io/pay/inv_x'), 'https ok');
});

test('checkout: a fixed pair sends network and currency; converted orders carry the rate', function () {
    $w = world();
    makeOrder(1, array('id_currency' => 3, 'total_paid_tax_incl' => 25.0));
    $checkout = new PayvifyCheckout(new FakeUrls(), 'bitcoin:BTC', 'https://payvify.io', $w->store, $w->shop, $w->client, $w->processor, $w->logger);
    $w->api->responder = function () {
        return createdResponse('inv_ffffffffffffffffffff');
    };
    ok($checkout->startForOrder(1)['ok'], 'ok');
    $body = json_decode($w->api->requests[0]['body'], true);
    eq('bitcoin', $body['network'], 'network');
    eq('BTC', $body['currency'], 'currency');
    eq('USD', $body['amount_currency'], 'sent in USD');
    eq(32.15, $body['amount'], 'converted amount');
    eq('GBP', $body['metadata']['order_currency'], 'original currency');
    eq('25.00', $body['metadata']['order_total'], 'original total');
    $row = $w->store->findByInvoiceId('inv_ffffffffffffffffffff');
    ok(abs($row['rate'] - 1.093004 / 0.85) < 1e-9, 'rate stored');
    eq('GBP', $row['order_currency'], 'order currency stored');
});

test('checkout: no rate means no invoice', function () {
    $w = world();
    makeOrder(1, array('id_currency' => 4));
    eq('currency', $w->checkout->startForOrder(1)['error'], 'JPY without a rate');
    eq(0, count($w->api->requests), 'no API call');
});

test('checkout: paid, review and non-awaiting orders get no new invoice', function () {
    $w = world();
    makeOrder(1, array('current_state' => PAID, 'history' => array(PAID)));
    eq('paid', $w->checkout->startForOrder(1)['error'], 'paid');
    makeOrder(2, array('current_state' => CANCELED));
    eq('not_awaiting', $w->checkout->startForOrder(2)['error'], 'cancelled');
    makeOrder(3);
    makeInvoice($w, 3, 'inv_00000000000000000003', array('status' => 'review'));
    eq('review', $w->checkout->startForOrder(3)['error'], 'review');
    eq(0, count($w->api->requests), 'no API call');
});

test('checkout: description is cut to 240 characters', function () {
    $w = world();
    makeOrder(1);
    $urls = new FakeUrls();
    $urls->shop = str_repeat('S', 400);
    $checkout = new PayvifyCheckout($urls, PayvifyRails::CUSTOMER_CHOICE, 'https://payvify.io', $w->store, $w->shop, $w->client, $w->processor, $w->logger);
    $payload = $checkout->payload(stored(1), PayvifyAmount::invoiceAmount(10, 'USD', null), 'USD', 10);
    eq(240, strlen($payload['description']), 'length');
});

// ------------------------------------------------------------------ polling

test('polling: a paid invoice found by GET marks the order paid (same amount rules)', function () {
    $w = world();
    makeOrder(1);
    makeOrder(2);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    makeInvoice($w, 2, 'inv_00000000000000000002');
    $w->api->responder = function ($method, $url) {
        if (substr($url, -24) === 'inv_00000000000000000001') {
            return array('status' => 200, 'body' => json_encode(paidBody(1, 'inv_00000000000000000001')), 'error' => '');
        }

        return array('status' => 200, 'body' => json_encode(paidBody(2, 'inv_00000000000000000002', array('requested_amount' => 1.0, 'base_amount' => 1.0))), 'error' => '');
    };
    $summary = $w->processor->pollRecent(20, 40);
    eq(2, $summary['checked'], 'checked');
    eq(1, $summary['paid'], 'paid');
    eq(1, $summary['review'], 'review');
    eq(PAID, stored(1)->current_state, 'order 1 paid');
    eq(AWAITING, stored(2)->current_state, 'order 2 amount mismatch not paid');
    foreach ($w->api->requests as $request) {
        eq('GET', $request['method'], 'GET');
        ok(!preg_grep('/^X-Payvify-Key/', $request['headers']), 'no key on GET');
    }
});

test('polling: only https (or a local test host) answers are trusted', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $plain = new PayvifyPaymentProcessor(SECRET, 'http://payvify.io', $w->store, $w->shop, $w->logger, $w->client);
    eq('not_configured', $plain->checkInvoice($w->store->findByInvoiceId('inv_00000000000000000001')), 'http base');
    eq(1, $plain->pollRecent()['errors'], 'poll refuses');
    eq(0, count($w->api->requests), 'nothing fetched');
});

test('polling: answers for another invoice or order are ignored; 48 h window; least recent first', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001');
    $w->api->responder = function () {
        return array('status' => 200, 'body' => json_encode(paidBody(1, 'inv_99999999999999999999')), 'error' => '');
    };
    eq('error', $w->processor->checkInvoice($w->store->findByInvoiceId('inv_00000000000000000001')), 'other invoice');
    $w->api->responder = function () {
        return array('status' => 200, 'body' => json_encode(paidBody(5, 'inv_00000000000000000001')), 'error' => '');
    };
    eq('error', $w->processor->checkInvoice($w->store->findByInvoiceId('inv_00000000000000000001')), 'other order');
    eq(AWAITING, stored(1)->current_state, 'not paid');
    $w2 = world();
    makeOrder(1);
    makeInvoice($w2, 1, 'inv_00000000000000000001', array('created_at' => gmdate('Y-m-d H:i:s', $w2->now - 49 * 3600)));
    eq('none', $w2->processor->checkOrder(1), 'older than 48 hours');
});

test('status checks of one order respect the minimum interval', function () {
    $w = world();
    makeOrder(1);
    makeInvoice($w, 1, 'inv_00000000000000000001', array('checked_at' => gmdate('Y-m-d H:i:s', $w->now - 10)));
    $w->api->responder = function () {
        return array('status' => 200, 'body' => json_encode(array('invoice_id' => 'inv_00000000000000000001', 'order_id' => '1', 'status' => 'pending')), 'error' => '');
    };
    eq('none', $w->processor->checkOrder(1, 6, 60), 'checked 10 s ago');
    eq('unchanged', $w->processor->checkOrder(1, 6, 0), 'no interval');
});

// ------------------------------------------------------------------ client and logger

test('client: test connection maps 400/401/403/other', function () {
    $w = world();
    $map = array(400 => 'valid', 401 => 'invalid_key', 403 => 'suspended', 429 => 'unreachable', 500 => 'unreachable', 0 => 'unreachable');
    foreach ($map as $status => $expected) {
        $w->api->responder = function () use ($status) {
            return array('status' => $status, 'body' => '{}', 'error' => '');
        };
        eq($expected, $w->client->testConnection(), 'HTTP ' . $status);
    }
    $last = end($w->api->requests);
    eq('{}', $last['body'], 'POSTs {}');
    eq('https://payvify.io/api/v1/invoices', $last['url'], 'url');
    eq(0, $w->client->getInvoice('../../etc')['status'], 'bad invoice id refused');
});

test('logger: keys, secrets and signatures are masked; PrestaShop-unsafe characters replaced', function () {
    $line = PayvifyLogger::clean('key ' . KEY . ' secret ' . SECRET . ' sig sha256=' . str_repeat('ab', 32) . ' <b>{x}</b>');
    ok(strpos($line, KEY) === false && strpos($line, SECRET) === false, 'masked: ' . $line);
    ok(strpos($line, 'abababab') === false, 'signature masked');
    ok(!preg_match('/[<>{}]/', $line), 'no <>{}');
    $w = world();
    $quiet = new PayvifyLogger(false, function ($severity, $line) use ($w) {
        $w->logs[] = $line;
    });
    $quiet->debug('hidden');
    $quiet->warning('shown');
    eq(array('Payvify: shown'), $w->logs, 'debug off by default');
});

test('notes: PrestaShop 8 internal note is appended with SQL; 1.7.8 gets a private message', function () {
    $w = world();
    $order = new OrderWithNote();
    $order->id = 9;
    $w->shop->addOrderNote($order, "Payvify payment confirmed: it's paid");
    ok(strpos(end(Db::$executed), 'UPDATE `ps_orders` SET `note` = TRIM(LEADING') === 0, 'SQL update');
    ok(strpos(end(Db::$executed), "it\\'s paid") !== false, 'escaped');
    $old = new Order();
    $old->id = 10;
    $w->shop->addOrderNote($old, 'expired');
    eq(true, Message::$added[0]['private'], 'private message');
});

// ------------------------------------------------------------------ run

$failed = 0;
foreach ($tests as $t) {
    try {
        call_user_func($t[1]);
        echo "  ok   {$t[0]}\n";
    } catch (Throwable $e) {
        ++$failed;
        echo "  FAIL {$t[0]}\n       " . $e->getMessage() . ' (' . basename($e->getFile()) . ':' . $e->getLine() . ")\n";
    }
}
echo sprintf("prestashop unit (PHP %s): %d/%d passed\n", PHP_VERSION, count($tests) - $failed, count($tests));
exit($failed ? 1 : 0);
