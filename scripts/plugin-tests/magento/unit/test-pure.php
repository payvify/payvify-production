<?php
/**
 * The pure rules: Rails (pairs), SettingsValidator, InvoiceAmount (currencies),
 * InvoiceRecords and WebhookValidator (signature, timestamp, amount, decisions).
 * These classes load with plain PHP, no stubs involved.
 */

declare(strict_types=1);

use Payvify\Payment\Model\InvoiceAmount;
use Payvify\Payment\Model\InvoiceRecords;
use Payvify\Payment\Model\Rails;
use Payvify\Payment\Model\SettingsValidator;
use Payvify\Payment\Model\WebhookValidator;

const EXPECTED_RAILS = [
    'base:USDC', 'base:USDT', 'base:EURC', 'base:ETH',
    'polygon:USDC', 'polygon:USDT', 'polygon:POL',
    'arbitrum:USDC', 'arbitrum:USDT', 'arbitrum:ETH',
    'bsc:USDC', 'bsc:USDT', 'bsc:BNB',
    'solana:USDC', 'solana:USDT', 'solana:EURC', 'solana:SOL',
    'bitcoin:BTC', 'litecoin:LTC', 'dogecoin:DOGE',
    'tron:USDT', 'tron:TRX',
];

test('rails: the 22 mainnet pairs, labels and the customer choice first', function (): void {
    $rails = new Rails();
    eq(EXPECTED_RAILS, array_keys(Rails::PAIRS), 'pairs in order');
    eq(23, count($rails->labels()), 'customer choice + 22 pairs');
    eq(Rails::CUSTOMER_CHOICE, array_key_first($rails->labels()), 'customer choice first');
    eq('Customer chooses on the Payvify payment page (every coin enabled on your store)', $rails->label(Rails::CUSTOMER_CHOICE), 'default label');
    eq('USDT on TRON (TRC-20)', $rails->label('tron:USDT'), 'tron label');
    eq('USDC on Arbitrum One', Rails::PAIRS['arbitrum:USDC'], 'arbitrum label');
    foreach (EXPECTED_RAILS as $pair) {
        ok($rails->isValidChoice($pair), $pair . ' valid');
        [$network, $currency] = explode(':', $pair);
        ok(isset(Rails::NETWORK_NAMES[$network]), $network . ' has a name');
    }
});

test('rails: pair parsing', function (): void {
    $rails = new Rails();
    eq(['network' => 'base', 'currency' => 'USDC'], $rails->parse('base:USDC'), 'base:USDC');
    eq(['network' => 'tron', 'currency' => 'TRX'], $rails->parse('tron:TRX'), 'tron:TRX');
    eq(['network' => 'dogecoin', 'currency' => 'DOGE'], $rails->parse('dogecoin:DOGE'), 'dogecoin');
    eq(null, $rails->parse(Rails::CUSTOMER_CHOICE), 'customer choice sends nothing');
    foreach (['base:BTC', 'BASE:USDC', 'base_sepolia:USDC', 'solana:ETH', ' base:USDC', '', 'base', 'base:USDC:x'] as $bad) {
        eq(null, $rails->parse($bad), 'not a pair: ' . var_export($bad, true));
        ok(!$rails->isValidChoice($bad), 'not a choice: ' . var_export($bad, true));
    }
    eq(null, $rails->parse(null), 'null');
    eq(null, $rails->parse(['base:USDC']), 'array');
    ok($rails->isValidChoice(Rails::CUSTOMER_CHOICE), 'customer choice valid');
    eq('base:USDC', $rails->normalizeChoice(' base:USDC '), 'trimmed');
    eq(Rails::CUSTOMER_CHOICE, $rails->normalizeChoice('garbage'), 'unknown falls back');
    eq(Rails::CUSTOMER_CHOICE, $rails->normalizeChoice(null), 'empty falls back');
    eq('BNB Smart Chain', $rails->networkName('bsc'), 'bsc name');
    eq('newchain', $rails->networkName('newchain'), 'unknown network as sent');
});

test('settings: API key and webhook secret formats', function (): void {
    $s = new SettingsValidator();
    ok($s->isValidApiKey('pvf_live_' . str_repeat('a1', 24)), 'valid key');
    ok(!$s->isValidApiKey('pvf_live_' . str_repeat('A1', 24)), 'upper case hex');
    ok(!$s->isValidApiKey('pvf_live_' . str_repeat('a', 47)), '47 hex');
    ok(!$s->isValidApiKey('pvf_live_' . str_repeat('a', 49)), '49 hex');
    ok(!$s->isValidApiKey('pvf_test_' . str_repeat('a', 48)), 'other prefix');
    ok(!$s->isValidApiKey(' pvf_live_' . str_repeat('a', 48)), 'leading space');
    ok(!$s->isValidApiKey('pvf_live_' . str_repeat('g', 48)), 'not hex');
    ok(!$s->isValidApiKey(null), 'null');
    ok($s->isValidWebhookSecret('whsec_' . str_repeat('0f', 24)), 'valid secret');
    ok(!$s->isValidWebhookSecret('whsec_' . str_repeat('0f', 23)), 'short secret');
    ok(!$s->isValidWebhookSecret('pvf_live_' . str_repeat('a', 48)), 'a key is not a secret');
    ok($s->isObscured('******'), 'asterisks');
    ok(!$s->isObscured(''), 'empty is not obscured');
    ok(!$s->isObscured('***a'), 'mixed');
});

test('settings: Payvify URL normalisation (https only, local http for tests)', function (): void {
    $s = new SettingsValidator();
    $cases = [
        'https://payvify.io' => 'https://payvify.io',
        'https://payvify.io/' => 'https://payvify.io',
        '  HTTPS://PayVify.IO//  ' => 'https://payvify.io',
        'https://payvify.io:8443' => 'https://payvify.io:8443',
        'http://localhost:4104' => 'http://localhost:4104',
        'http://127.0.0.1:4104/' => 'http://127.0.0.1:4104',
        'http://host.docker.internal:4104' => 'http://host.docker.internal:4104',
        'http://payvify.io' => null,
        'https://payvify.io/api' => null,
        'https://user:pass@payvify.io' => null,
        'https://payvify.io?x=1' => null,
        'https://payvify.io#x' => null,
        'ftp://payvify.io' => null,
        'javascript:alert(1)' => null,
        'payvify.io' => null,
        'https://pay vify.io' => null,
        'https://-bad.example' => null,
        '' => null,
    ];
    foreach ($cases as $input => $expected) {
        eq($expected, $s->normalizeBaseUrl((string) $input), 'normalize ' . var_export($input, true));
    }
    eq(null, $s->normalizeBaseUrl(null), 'null');
    ok($s->isAuthoritativeBase('https://payvify.io'), 'normalized https');
    ok($s->isAuthoritativeBase('http://host.docker.internal:4104'), 'local test host');
    ok(!$s->isAuthoritativeBase('https://payvify.io/'), 'not normalized');
    ok(!$s->isAuthoritativeBase('http://payvify.io'), 'plain http');
    ok(!$s->isAuthoritativeBase(''), 'empty');
});

test('settings: payment page address and plain text', function (): void {
    $s = new SettingsValidator();
    ok($s->isAllowedPaymentUrl('https://payvify.io/pay/inv_0123456789abcdef0123', 'https://payvify.io'), 'https page');
    ok(!$s->isAllowedPaymentUrl('http://payvify.io/pay/inv_x', 'https://payvify.io'), 'http page with https API');
    ok($s->isAllowedPaymentUrl('http://host.docker.internal:4104/pay/inv_x', 'http://host.docker.internal:4104'), 'local test page');
    ok(!$s->isAllowedPaymentUrl('http://evil.example/pay/inv_x', 'http://host.docker.internal:4104'), 'http to another host');
    ok(!$s->isAllowedPaymentUrl('javascript:alert(1)', 'https://payvify.io'), 'javascript');
    ok(!$s->isAllowedPaymentUrl('https://user:pw@payvify.io/pay/x', 'https://payvify.io'), 'credentials');
    ok(!$s->isAllowedPaymentUrl(null, 'https://payvify.io'), 'null');
    eq('Pay now', $s->cleanText('<b>Pay</b> now', 128, 'D'), 'tags removed');
    eq('D', $s->cleanText('   ', 128, 'D'), 'empty uses the default');
    eq('ab', $s->cleanText("a\x07b", 128, 'D'), 'control characters removed');
    eq(5, mb_strlen($s->cleanText('abcdefgh', 5, 'D')), 'length limit');
    eq(SettingsValidator::DEFAULT_TITLE, 'Pay with crypto', 'default title');
    eq(
        "Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant's wallet.",
        SettingsValidator::DEFAULT_DESCRIPTION,
        'default description'
    );
});

test('amount: USD and EUR orders are sent as they are', function (): void {
    $a = new InvoiceAmount();
    eq(
        ['amount' => 25.0, 'amount_currency' => 'USD', 'source' => 'order', 'rate' => 1.0],
        $a->resolve(['order_currency' => 'USD', 'grand_total' => '25.0000', 'base_currency' => 'USD', 'base_grand_total' => '25.0000']),
        'USD order'
    );
    eq(
        ['amount' => 19.99, 'amount_currency' => 'EUR', 'source' => 'order', 'rate' => 1.0],
        $a->resolve(['order_currency' => 'eur', 'grand_total' => '19.9900', 'base_currency' => 'USD', 'base_grand_total' => '21.5900']),
        'EUR display currency, sent in EUR'
    );
    eq(10.01, $a->resolve(['order_currency' => 'USD', 'grand_total' => '10.005', 'base_currency' => 'USD', 'base_grand_total' => '10.005'])['amount'], 'rounded half up to cents');
});

test('amount: other currencies use the base total or a Magento rate (currency conversion)', function (): void {
    $a = new InvoiceAmount();
    eq(
        ['amount' => 25.0, 'amount_currency' => 'USD', 'source' => 'base', 'rate' => 1.0],
        $a->resolve(['order_currency' => 'GBP', 'grand_total' => '19.6800', 'base_currency' => 'USD', 'base_grand_total' => '25.0000']),
        'GBP display, USD base: the base total'
    );
    eq(
        ['amount' => 19.99, 'amount_currency' => 'EUR', 'source' => 'base', 'rate' => 1.0],
        $a->resolve(['order_currency' => 'GBP', 'grand_total' => '17.0000', 'base_currency' => 'EUR', 'base_grand_total' => '19.9900']),
        'GBP display, EUR base'
    );
    eq(
        ['amount' => 12.7, 'amount_currency' => 'USD', 'source' => 'converted', 'rate' => 1.27],
        $a->resolve(['order_currency' => 'GBP', 'grand_total' => '10.0000', 'base_currency' => 'GBP', 'base_grand_total' => '10.0000'], ['USD' => 1.27, 'EUR' => 1.17]),
        'GBP base: converted to USD'
    );
    eq(
        ['amount' => 11.7, 'amount_currency' => 'EUR', 'source' => 'converted', 'rate' => 1.17],
        $a->resolve(['order_currency' => 'GBP', 'grand_total' => '10.0000', 'base_currency' => 'GBP', 'base_grand_total' => '10.0000'], ['USD' => null, 'EUR' => '1.17']),
        'no USD rate: EUR'
    );
    eq(12.35, $a->resolve(['order_currency' => 'GBP', 'grand_total' => '10', 'base_currency' => 'GBP', 'base_grand_total' => '10'], ['USD' => 1.2345])['amount'], 'converted then rounded');
    eq(null, $a->resolve(['order_currency' => 'GBP', 'grand_total' => '10', 'base_currency' => 'GBP', 'base_grand_total' => '10'], []), 'no rate: not offered');
    eq(null, $a->resolve(['order_currency' => 'GBP', 'grand_total' => '10', 'base_currency' => 'GBP', 'base_grand_total' => '10'], ['USD' => 0, 'EUR' => -1]), 'bad rates');
    eq(null, $a->resolve(['order_currency' => 'USD', 'grand_total' => '0.05', 'base_currency' => 'USD', 'base_grand_total' => '0.05']), 'below 0.10');
    eq(0.1, $a->resolve(['order_currency' => 'USD', 'grand_total' => '0.10', 'base_currency' => 'USD', 'base_grand_total' => '0.10'])['amount'], '0.10 accepted');
    eq(null, $a->resolve(['order_currency' => 'USD', 'grand_total' => '10000000.01', 'base_currency' => 'USD', 'base_grand_total' => '1']), 'above the maximum');
    eq(null, $a->resolve(['order_currency' => 'USD', 'grand_total' => 'abc', 'base_currency' => 'USD', 'base_grand_total' => '1']), 'not a number');
});

test('amount: the expected total is computed the way the invoice was', function (): void {
    $a = new InvoiceAmount();
    $order = ['order_currency' => 'EUR', 'grand_total' => '19.9900', 'base_currency' => 'USD', 'base_grand_total' => '21.5900'];
    eq(19.99, $a->expected($order, 'order', 'EUR', '1'), 'order source');
    eq(null, $a->expected($order, 'order', 'USD', '1'), 'order currency changed');
    eq(21.59, $a->expected($order, 'base', 'USD', '1'), 'base source');
    eq(null, $a->expected($order, 'base', 'EUR', '1'), 'base currency differs');
    $gbp = ['order_currency' => 'GBP', 'grand_total' => '10', 'base_currency' => 'GBP', 'base_grand_total' => '10'];
    eq(12.7, $a->expected($gbp, 'converted', 'USD', '1.27'), 'stored rate');
    eq(null, $a->expected($gbp, 'converted', 'USD', '0'), 'bad stored rate');
    eq(null, $a->expected($gbp, 'magic', 'USD', '1'), 'unknown source');
    eq(null, $a->expected($order, 'order', 'GBP', '1'), 'invoice currency must be USD or EUR');
    ok($a->matches(10.00, 10.01), 'one cent');
    ok(!$a->matches(10.00, 10.02), 'two cents');
    ok($a->matches('10.00', 10), 'string and int');
    ok(!$a->matches('abc', 10), 'not numeric');
    eq('12.30', $a->format(12.3), 'format');
});

test('records: encode, decode, merge, limit, latest and open invoice', function (): void {
    $r = new InvoiceRecords();
    eq([], $r->decode(''), 'empty');
    eq([], $r->decode('garbage'), 'not JSON');
    eq([], $r->decode('[1,2]'), 'a list');
    eq([], $r->decode(null), 'null');
    eq(['inv_abcdef' => ['x' => 1, 'id' => 'inv_abcdef']], $r->decode('{"inv_abcdef":{"x":1},"bad":{"x":2},"inv_zz":3}'), 'bad keys skipped');
    $now = 1_800_000_000;
    $records = $r->put([], 'inv_aaaaaa1', ['status' => 'pending', 'created_at' => $now - 100, 'expires_at' => $now + 1000, 'payment_url' => 'https://payvify.io/pay/inv_aaaaaa1']);
    $records = $r->put($records, 'inv_aaaaaa1', ['status' => 'confirming']);
    eq('confirming', $records['inv_aaaaaa1']['status'], 'merged');
    eq('https://payvify.io/pay/inv_aaaaaa1', $records['inv_aaaaaa1']['payment_url'], 'kept other fields');
    eq($records, $r->decode($r->encode($records)), 'round trip');
    eq('inv_aaaaaa1', $r->openRecord($records, $now)['id'] ?? null, 'confirming is reused');
    $records = $r->put($records, 'inv_aaaaaa1', ['status' => 'pending']);
    eq('inv_aaaaaa1', $r->openRecord($records, $now)['id'] ?? null, 'pending and not expired');
    eq('inv_aaaaaa1', $r->openRecord($records, $now + 999)['id'] ?? null, 'one second left: still reused (never a second open invoice)');
    eq(null, $r->openRecord($records, $now + 1000), 'at expires_at: not reused');
    $records = $r->put($records, 'inv_bbbbbb2', ['status' => 'expired', 'created_at' => $now - 10, 'expires_at' => $now - 5, 'payment_url' => 'https://payvify.io/pay/inv_bbbbbb2']);
    eq('inv_bbbbbb2', $r->latest($records)['id'], 'latest');
    eq(null, $r->openRecord($records, $now), 'latest expired: create a new one');
    $many = [];
    for ($i = 0; $i < 14; ++$i) {
        $many = $r->put($many, sprintf('inv_%06d', $i), ['created_at' => $now + $i, 'status' => 'expired']);
    }
    eq(InvoiceRecords::MAX_RECORDS, count($many), 'limited');
    ok(isset($many['inv_000013']) && !isset($many['inv_000000']), 'oldest dropped');
    ok($r->isInvoiceId('inv_0123456789abcdef0123'), 'invoice id');
    ok(!$r->isInvoiceId('inv_12'), 'short');
    ok(!$r->isInvoiceId('INV_0123456789abcdef0123'), 'upper case prefix');
    ok(!$r->isInvoiceId('inv_0123-456789'), 'dash');
});

test('records: which invoices a status check asks about', function (): void {
    $r = new InvoiceRecords();
    $now = 1_800_000_000;
    $records = [];
    $records = $r->put($records, 'inv_old000', ['status' => 'pending', 'created_at' => $now - 200000]);
    $records = $r->put($records, 'inv_paid00', ['status' => 'paid', 'created_at' => $now - 100]);
    $records = $r->put($records, 'inv_exp000', ['status' => 'expired', 'created_at' => $now - 5000]);
    $records = $r->put($records, 'inv_new000', ['status' => 'pending', 'created_at' => $now - 50]);
    $records = $r->put($records, 'inv_conf00', ['status' => 'confirming', 'created_at' => $now - 70]);
    eq(['inv_new000', 'inv_conf00', 'inv_exp000'], array_column($r->checkable($records, $now, 172800), 'id'), 'open ones within 48 hours, newest first');
    ok($r->hasOtherPaid($records, 'inv_new000'), 'another invoice is paid');
    ok(!$r->hasOtherPaid($records, 'inv_paid00'), 'not counting itself');
});

test('signature: accept the exact HMAC, reject everything else', function (): void {
    $v = new WebhookValidator();
    $secret = 'whsec_' . str_repeat('ab', 24);
    $body = '{"invoice_id":"inv_x","status":"paid"}';
    $good = 'sha256=' . hash_hmac('sha256', $body, $secret);
    eq($good, $v->expectedSignature($body, $secret), 'expected value');
    ok($v->isValidSignature($body, $good, $secret), 'valid');
    ok($v->isValidSignature($body, '  ' . strtoupper($good) . ' ', $secret), 'case and spaces');
    ok(!$v->isValidSignature($body . ' ', $good, $secret), 'body changed');
    ok(!$v->isValidSignature($body, $good, 'whsec_' . str_repeat('cd', 24)), 'other secret');
    ok(!$v->isValidSignature($body, null, $secret), 'missing header');
    ok(!$v->isValidSignature($body, false, $secret), 'missing header (false)');
    ok(!$v->isValidSignature($body, '', $secret), 'empty header');
    ok(!$v->isValidSignature($body, 'sha256=', $secret), 'no digest');
    ok(!$v->isValidSignature($body, hash_hmac('sha256', $body, $secret), $secret), 'no sha256= prefix');
    ok(!$v->isValidSignature($body, $good, ''), 'no secret saved');
    ok(!$v->isValidSignature($body, str_repeat('a', 300), $secret), 'too long');
});

test('timestamp: ISO 8601 parsing and the 15 minute window', function (): void {
    $v = new WebhookValidator();
    eq(1764497700, $v->parseTimestamp('2025-11-30T10:15:00Z'), 'Z');
    eq(1764497700, $v->parseTimestamp('2025-11-30T10:15:00.123Z'), 'milliseconds');
    eq(1764497700, $v->parseTimestamp('2025-11-30T11:15:00+01:00'), 'offset');
    foreach (['', 'yesterday', '2025-11-30', '30/11/2025 10:15', '2025-11-30T10:15:00Zjunk'] as $bad) {
        eq(null, $v->parseTimestamp($bad), 'not a time: ' . $bad);
    }
    eq(null, $v->parseTimestamp(1764497700), 'a number is not accepted');
    ok($v->isFresh(1000, 1000 + 900), 'exactly 15 minutes');
    ok(!$v->isFresh(1000, 1000 + 901), 'older');
    ok(!$v->isFresh(1000 + 901, 1000), 'from the future');
});

test('payload: malformed JSON, stale timestamp and required fields', function (): void {
    $v = new WebhookValidator();
    $now = time();
    $ts = static function (int $offset): string {
        return gmdate('Y-m-d\TH:i:s', time() + $offset) . '.000Z';
    };
    eq(400, $v->parsePayload('{not json', $now)['status'], 'malformed');
    eq('Malformed JSON.', $v->parsePayload('[1,2,3]', $now)['error'], 'a list');
    eq('Missing or invalid timestamp.', $v->parsePayload('{"invoice_id":"inv_x","order_id":"1"}', $now)['error'], 'no timestamp');
    $stale = $v->parsePayload(json_encode(['invoice_id' => 'inv_x', 'order_id' => '1', 'timestamp' => $ts(-1200)]), $now);
    eq([false, 400], [$stale['ok'], $stale['status']], 'stale (20 minutes old)');
    has($stale['error'], 'Stale timestamp', 'stale message');
    eq(400, $v->parsePayload(json_encode(['invoice_id' => 'inv_x', 'order_id' => '1', 'timestamp' => $ts(1200)]), $now)['status'], 'from the future');
    ok($v->parsePayload(json_encode(['invoice_id' => 'inv_x', 'order_id' => '1', 'timestamp' => $ts(-840)]), $now)['ok'], '14 minutes old is fine');
    eq('Missing invoice_id.', $v->parsePayload(json_encode(['order_id' => '1', 'timestamp' => $ts(0)]), $now)['error'], 'no invoice');
    eq('Missing order_id.', $v->parsePayload(json_encode(['invoice_id' => 'inv_x', 'timestamp' => $ts(0)]), $now)['error'], 'no order');
    ok($v->parsePayload(json_encode(['invoice_id' => 'inv_x', 'order_id' => 12, 'timestamp' => $ts(0)]), $now)['ok'], 'numeric order id');
});

test('amount check: requested_amount with amount_currency, else base_amount in USD', function (): void {
    $v = new WebhookValidator();
    ok($v->checkAmount(['requested_amount' => 25, 'amount_currency' => 'USD', 'base_amount' => 25], 25.0, 'USD')['ok'], 'USD');
    ok($v->checkAmount(['requested_amount' => '19.99', 'amount_currency' => 'EUR', 'base_amount' => 21.59], 19.99, 'EUR')['ok'], 'EUR (base differs, as it should)');
    ok($v->checkAmount(['requested_amount' => 25.01, 'amount_currency' => 'USD', 'base_amount' => 25.01], 25.0, 'USD')['ok'], 'one cent tolerance');
    $low = $v->checkAmount(['requested_amount' => 24.98, 'amount_currency' => 'USD', 'base_amount' => 24.98], 25.0, 'USD');
    ok(!$low['ok'], 'two cents short');
    has($low['reason'], 'Payvify reports 24.98 USD, the order total is 25.00 USD.', 'reason');
    ok(!$v->checkAmount(['requested_amount' => 25, 'amount_currency' => 'EUR'], 25.0, 'USD')['ok'], 'currency mismatch');
    $base = $v->checkAmount(['requested_amount' => 25, 'amount_currency' => 'USD', 'base_amount' => 24], 25.0, 'USD');
    ok(!$base['ok'], 'USD value tampered');
    has($base['reason'], 'USD value of 24.00', 'base reason');
    ok($v->checkAmount(['base_amount' => 25], 25.0, 'USD')['ok'], 'only base_amount, USD invoice');
    ok(!$v->checkAmount(['base_amount' => 21.59], 19.99, 'EUR')['ok'], 'only base_amount, EUR invoice cannot be checked');
    ok(!$v->checkAmount([], 25.0, 'USD')['ok'], 'nothing reported');
    ok(!$v->checkAmount(['requested_amount' => 25, 'amount_currency' => 'USD'], null, 'USD')['ok'], 'unknown order total');
    ok(!$v->checkAmount(['requested_amount' => 'abc', 'amount_currency' => 'USD'], 25.0, 'USD')['ok'], 'not a number');
});

test('decisions: paid, already paid, amount mismatch, expired, open, review', function (): void {
    $v = new WebhookValidator();
    $paid = ['status' => 'paid', 'requested_amount' => 25.0, 'amount_currency' => 'USD', 'base_amount' => 25.0];
    $ctx = ['known_invoice' => true, 'stored_status' => 'pending', 'order_state' => 'awaiting', 'expected_amount' => 25.0, 'invoice_currency' => 'USD'];
    $d = $v->decide($paid, ['known_invoice' => false] + $ctx);
    eq(['invoice_mismatch', 400, false, null], [$d['action'], $d['http'], $d['note'], $d['status']], 'unknown invoice');
    $d = $v->decide($paid, $ctx);
    eq(['mark_paid', 200, true, 'paid'], [$d['action'], $d['http'], $d['note'], $d['status']], 'mark paid');
    $d = $v->decide(['status' => 'PAID'] + $paid, $ctx);
    eq('mark_paid', $d['action'], 'status is case-insensitive');
    $d = $v->decide($paid, ['stored_status' => 'paid', 'order_state' => 'paid'] + $ctx);
    eq(['already_paid', 200, false, null], [$d['action'], $d['http'], $d['note'], $d['status']], 'second webhook is a no-op');
    $short = ['requested_amount' => 20.0, 'base_amount' => 20.0] + $paid;
    $d = $v->decide($short, $ctx);
    eq(['amount_mismatch', 200, true, 'review'], [$d['action'], $d['http'], $d['note'], $d['status']], 'amount mismatch: note only');
    $d = $v->decide($short, ['stored_status' => 'review'] + $ctx);
    eq(['amount_mismatch', false], [$d['action'], $d['note']], 'mismatch noted once');
    $d = $v->decide($paid, ['order_state' => 'paid'] + $ctx);
    eq(['paid_elsewhere', true, 'paid'], [$d['action'], $d['note'], $d['status']], 'order already paid by another invoice');
    $d = $v->decide($paid, ['order_state' => 'closed'] + $ctx);
    eq(['needs_review', true, 'review'], [$d['action'], $d['note'], $d['status']], 'canceled order');
    $d = $v->decide($paid, ['order_state' => 'other', 'stored_status' => 'review'] + $ctx);
    eq(['needs_review', false], [$d['action'], $d['note']], 'review noted once');
    $d = $v->decide(['status' => 'expired'], $ctx);
    eq(['expired', true, 'expired'], [$d['action'], $d['note'], $d['status']], 'expired: note');
    $d = $v->decide(['status' => 'expired'], ['stored_status' => 'expired'] + $ctx);
    eq(['unchanged', false, null], [$d['action'], $d['note'], $d['status']], 'expired once');
    $d = $v->decide(['status' => 'expired'], ['order_state' => 'paid'] + $ctx);
    eq(['expired', false], [$d['action'], $d['note']], 'expired on a paid order: no note');
    $d = $v->decide(['status' => 'confirming'], $ctx);
    eq(['open', false, 'confirming'], [$d['action'], $d['note'], $d['status']], 'confirming recorded');
    $d = $v->decide(['status' => 'pending'], $ctx);
    eq('unchanged', $d['action'], 'pending again');
    $d = $v->decide(['status' => 'pending'], ['stored_status' => 'paid'] + $ctx);
    eq('unchanged', $d['action'], 'never back from paid');
    $d = $v->decide(['status' => 'refunded'], $ctx);
    eq(['ignored', 200], [$d['action'], $d['http']], 'unknown status');
});

test('notes: the exact texts the merchant sees', function (): void {
    $v = new WebhookValidator();
    $fields = $v->paymentFields(['network' => 'base', 'currency' => 'USDC', 'pay_amount' => '25.00', 'tx_hash' => '0x' . str_repeat('ab', 32)]);
    eq('25.00 USDC on Base. Transaction: 0x' . str_repeat('ab', 32), $v->paymentSummary($fields), 'summary');
    $note = $v->noteText(['action' => 'mark_paid', 'reason' => ''], 'inv_0123456789abcdef0123', $fields);
    ok(strpos($note, 'Payvify payment confirmed: 25.00 USDC on Base. Transaction: 0x') === 0, 'paid note: ' . $note);
    has($note, 'inv_0123456789abcdef0123', 'paid note names the invoice');
    ok(strpos($v->noteText(['action' => 'expired', 'reason' => ''], 'inv_x', $fields), 'Payvify invoice expired without payment') === 0, 'expired note');
    $mismatch = $v->noteText(['action' => 'amount_mismatch', 'reason' => 'Payvify reports 20.00 USD, the order total is 25.00 USD.'], 'inv_x', $fields);
    has($mismatch, 'does not match this order, so the order was not changed.', 'mismatch note');
    has($mismatch, 'Payvify reports 20.00 USD', 'mismatch reason');
    has($v->noteText(['action' => 'needs_review', 'reason' => ''], 'inv_x', $fields, 'in the status "Canceled"'), 'in the status "Canceled", so it was not changed', 'review note');
    eq('', $v->noteText(['action' => 'already_paid', 'reason' => ''], 'inv_x', $fields), 'no note');
    $empty = $v->paymentFields(['tx_hash' => '<script>', 'network' => 'Base', 'currency' => 'usdc', 'pay_amount' => '1e5']);
    eq(['network' => '', 'currency' => '', 'pay_amount' => '', 'tx_hash' => ''], $empty, 'unexpected shapes dropped');
    eq('unknown amount. Transaction: not reported', $v->paymentSummary($empty), 'summary without fields');
    eq('12', $v->paymentFields(['pay_amount' => 12])['pay_amount'], 'numeric pay_amount');
    eq('', $v->paymentFields(['tx_hash' => str_repeat('a', 101)])['tx_hash'], 'tx hash too long');
});
