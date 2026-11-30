<?php
// Test cases for the Payvify WHMCS module. Loaded by run.php, which provides
// test(), ok(), eq(), contains(), throws() and the helpers used below.

use Payvify\Whmcs\AdminUi;
use Payvify\Whmcs\ApiClient;
use Payvify\Whmcs\Entry;
use Payvify\Whmcs\Money;
use Payvify\Whmcs\Payments;
use Payvify\Whmcs\Poller;
use Payvify\Whmcs\Rails;
use Payvify\Whmcs\Security;
use Payvify\Whmcs\Settings;
use Payvify\Whmcs\Store;
use PayvifyTest\Db;
use PayvifyTest\HarnessExit;
use PayvifyTest\Query;

// ======================================================================
// Pure rules
// ======================================================================

test('rails: the 22 pairs with their labels, the customer choice first', function () {
    $expected = [
        'base:USDC', 'base:USDT', 'base:EURC', 'base:ETH',
        'polygon:USDC', 'polygon:USDT', 'polygon:POL',
        'arbitrum:USDC', 'arbitrum:USDT', 'arbitrum:ETH',
        'bsc:USDC', 'bsc:USDT', 'bsc:BNB',
        'solana:USDC', 'solana:USDT', 'solana:EURC', 'solana:SOL',
        'bitcoin:BTC', 'litecoin:LTC', 'dogecoin:DOGE',
        'tron:USDT', 'tron:TRX',
    ];
    eq($expected, array_keys(Rails::pairs()), 'the pairs, in order');
    eq('USDT on TRON (TRC-20)', Rails::pairs()['tron:USDT'], 'TRC-20 label');
    eq('Bitcoin (BTC)', Rails::pairs()['bitcoin:BTC'], 'BTC label');
    $options = Rails::options();
    eq(23, count($options), 'customer choice + 22 pairs');
    eq('customer', array_keys($options)[0], 'the customer choice is the first (default) option');
    eq(['network' => 'base', 'currency' => 'USDC'], Rails::split('base:USDC'), 'split base:USDC');
    eq(['network' => 'tron', 'currency' => 'TRX'], Rails::split('tron:TRX'), 'split tron:TRX');
    eq(null, Rails::split('customer'), 'the customer choice sends nothing');
    eq(null, Rails::split('base:BTC'), 'an unknown pair sends nothing');
    eq(null, Rails::split(null), 'null');
    ok(Rails::isValidChoice('customer') && Rails::isValidChoice('dogecoin:DOGE'), 'valid choices');
    ok(!Rails::isValidChoice('base:BTC') && !Rails::isValidChoice('') && !Rails::isValidChoice(['base:USDC']), 'invalid choices');
    eq('BNB Smart Chain', Rails::networkName('bsc'), 'network name');
});

test('settings: API key, webhook secret and Payvify URL formats', function () {
    ok(Settings::isValidApiKey(API_KEY), 'a valid key');
    ok(!Settings::isValidApiKey(strtoupper(API_KEY)), 'upper case is refused');
    ok(!Settings::isValidApiKey(substr(API_KEY, 0, -1)), '47 characters are refused');
    ok(!Settings::isValidApiKey('pvf_user_' . str_repeat('a', 48)), 'another prefix is refused');
    ok(!Settings::isValidApiKey(API_KEY . "\n"), 'a trailing newline is refused');
    ok(Settings::isValidWebhookSecret(SECRET), 'a valid secret');
    ok(!Settings::isValidWebhookSecret('whsec_' . str_repeat('g', 48)), 'non-hex secret is refused');
    eq('https://payvify.io', Settings::normalizeApiBase('https://payvify.io/'), 'trailing slash stripped');
    eq('https://payvify.io', Settings::normalizeApiBase(' HTTPS://PAYVIFY.IO '), 'case and spaces');
    eq('https://payvify.io:8443', Settings::normalizeApiBase('https://payvify.io:8443'), 'a port is kept');
    eq('http://localhost:4105', Settings::normalizeApiBase('http://localhost:4105'), 'http on localhost for tests');
    eq('http://host.docker.internal:4105', Settings::normalizeApiBase('http://host.docker.internal:4105/'), 'http on host.docker.internal');
    eq(null, Settings::normalizeApiBase('http://payvify.io'), 'plain http is refused');
    eq(null, Settings::normalizeApiBase('https://payvify.io/api'), 'a path is refused');
    eq(null, Settings::normalizeApiBase('https://user:pw@payvify.io'), 'credentials are refused');
    eq(null, Settings::normalizeApiBase('https://payvify.io/?x=1'), 'a query is refused');
    eq(null, Settings::normalizeApiBase('javascript:alert(1)'), 'another scheme is refused');
    eq(null, Settings::normalizeApiBase('https://pay vify.io'), 'spaces are refused');

    $empty = Settings::fromParams(['type' => 'Invoices']);
    eq('https://payvify.io', $empty->apiBase, 'the URL defaults to https://payvify.io');
    eq('customer', $empty->coins, 'the coins default to the customer choice');
    eq(Settings::DEFAULT_DESCRIPTION, $empty->description, 'the description defaults');
    eq(Settings::DEFAULT_TITLE, $empty->displayName, 'the title defaults to Pay with crypto');
    ok(!$empty->debug, 'debug is off by default');
    ok(!$empty->canCreateInvoices(), 'nothing can be created without a key and secret');
    eq(2, count($empty->problems), 'missing key and secret are reported');

    $bad = Settings::fromParams(['type' => 'Invoices', 'apiKey' => 'pvf_live_x', 'webhookSecret' => SECRET, 'apiBase' => 'http://evil.example', 'coins' => 'base:BTC', 'debug' => 'on']);
    ok(!$bad->hasValidApiKey() && !$bad->hasValidApiBase(), 'bad key and URL');
    eq('customer', $bad->coins, 'an unknown pair falls back to the customer choice');
    eq(3, count($bad->problems), 'key, URL and coins problems');
    ok($bad->debug, 'yesno "on" is true');

    $good = Settings::fromParams(base_params());
    ok($good->canCreateInvoices() && $good->canPoll(), 'complete settings');
    eq([API_KEY, SECRET], $good->secrets(), 'secrets for masking');

    eq([], Settings::validationErrors(base_params()), 'valid settings save');
    eq([], Settings::validationErrors(['apiKey' => '', 'webhookSecret' => '', 'apiBase' => '']), 'empty values save (not configured yet)');
    eq(4, count(Settings::validationErrors(['apiKey' => 'nope', 'webhookSecret' => 'whsec_1', 'apiBase' => 'ftp://x', 'coins' => 'x:y'])), 'four errors');
});

test('payvify_config_validate refuses invalid values with InvalidConfiguration', function () {
    $e = throws(function () {
        payvify_config_validate(base_params(['apiKey' => 'pvf_live_short']));
    }, 'WHMCS\\Exception\\Module\\InvalidConfiguration', 'a short key is refused');
    contains('pvf_live_ followed by 48 characters', $e->getMessage(), 'the message explains the format');
    payvify_config_validate(base_params());
    payvify_config_validate(['apiKey' => '', 'webhookSecret' => '', 'apiBase' => 'https://payvify.io', 'coins' => 'customer']);
});

test('signatures: hash_equals of sha256= HMAC of the raw body with the whole secret', function () {
    $raw = '{"status":"paid","invoice_id":"inv_0123456789abcdef0123"}';
    $sig = 'sha256=' . hash_hmac('sha256', $raw, SECRET);
    eq($sig, Security::sign($raw, SECRET), 'the signature format');
    ok(Security::isValidSignature($raw, $sig, SECRET), 'a valid signature');
    ok(Security::isValidSignature($raw, strtoupper(substr($sig, 0, 7)) . strtoupper(substr($sig, 7)), SECRET), 'case does not matter');
    ok(!Security::isValidSignature($raw . ' ', $sig, SECRET), 'a changed body');
    ok(!Security::isValidSignature($raw, Security::sign($raw, 'whsec_' . str_repeat('1', 48)), SECRET), 'another secret');
    ok(!Security::isValidSignature($raw, null, SECRET), 'a missing header');
    ok(!Security::isValidSignature($raw, '', SECRET), 'an empty header');
    ok(!Security::isValidSignature($raw, substr($sig, 7), SECRET), 'without the sha256= prefix');
    ok(!Security::isValidSignature($raw, $sig, ''), 'no secret configured');
});

test('timestamps: ISO 8601 parsing and the 15-minute window', function () {
    eq(gmmktime(10, 15, 0, 11, 30, 2026), Security::parseTimestamp('2026-11-30T10:15:00.123Z'), 'fractional Z');
    eq(gmmktime(8, 15, 0, 11, 30, 2026), Security::parseTimestamp('2026-11-30T10:15:00+02:00'), 'offset');
    eq(gmmktime(10, 15, 0, 11, 30, 2026), Security::parseTimestamp('2026-11-30T10:15:00'), 'no zone means UTC');
    eq(null, Security::parseTimestamp('yesterday'), 'not a date');
    eq(null, Security::parseTimestamp(1764497700), 'a number is not accepted');
    eq(null, Security::parseTimestamp(str_repeat('1', 70)), 'too long');
    $now = time();
    $iso = static function (int $t): string {
        return gmdate('Y-m-d\TH:i:s.000\Z', $t);
    };
    ok(Security::isFresh($iso($now), $now), 'now');
    ok(Security::isFresh($iso($now - 14 * 60), $now), '14 minutes old');
    ok(!Security::isFresh($iso($now - 16 * 60), $now), '16 minutes old is stale');
    ok(!Security::isFresh($iso($now + 16 * 60), $now), '16 minutes ahead is refused');
});

test('link tokens are bound to the purpose, the invoice and the secret', function () {
    $token = Security::linkToken('pay', 101, SECRET);
    ok((bool) preg_match('/^[a-f0-9]{64}$/', $token), '64 hex characters');
    eq($token, Security::linkToken('pay', 101, SECRET), 'deterministic');
    ok(Security::checkLinkToken('pay', 101, $token, SECRET), 'accepted');
    ok(!Security::checkLinkToken('pay', 102, $token, SECRET), 'another invoice');
    ok(!Security::checkLinkToken('return', 101, $token, SECRET), 'another purpose');
    ok(!Security::checkLinkToken('pay', 101, $token, 'whsec_' . str_repeat('2', 48)), 'another secret');
    ok(!Security::checkLinkToken('pay', 101, $token, ''), 'no secret');
    ok(!Security::checkLinkToken('pay', 101, strtoupper($token), SECRET), 'a malformed token');
    ok(!Security::checkLinkToken('pay', 101, ['x'], SECRET), 'an array');
    $admin = Security::adminToken('test', 1, 'session-a', 'material');
    ok(Security::checkAdminToken('test', 1, 'session-a', 'material', $admin), 'admin token accepted');
    ok(!Security::checkAdminToken('test', 2, 'session-a', 'material', $admin), 'another admin');
    ok(!Security::checkAdminToken('test', 1, 'session-b', 'material', $admin), 'another session');
    eq('', Security::adminToken('test', 0, 'session-a', 'material'), 'no admin, no token');
    eq('', Security::adminToken('test', 1, 'session-a', ''), 'no settings, no token');
});

test('money: rounding, the 0.01 tolerance and conversion with the WHMCS rates', function () {
    $currencies = platform()->currencies();
    eq(10.01, Money::round(10.005), 'half up');
    eq('12.30', Money::format(12.3), 'format');
    ok(Money::matches(10.00, 10.01) && !Money::matches(10.00, 10.02), 'tolerance 0.01');
    eq(['amount' => 10.0, 'amount_currency' => 'USD', 'rate' => 1.0, 'converted' => false], Money::invoiceAmount(10, 'USD', $currencies), 'USD as it is');
    eq(['amount' => 20.5, 'amount_currency' => 'EUR', 'rate' => 1.0, 'converted' => false], Money::invoiceAmount(20.5, 'eur', $currencies), 'EUR as it is');
    $gbp = Money::invoiceAmount(79.00, 'GBP', $currencies);
    eq(100.0, $gbp['amount'], '79 GBP is 100 USD at 0.79');
    eq('USD', $gbp['amount_currency'], 'converted to USD');
    ok(abs($gbp['rate'] - 1 / 0.79) < 1e-12 && $gbp['converted'], 'the rate is stored');
    eq(100.0, Money::invoiceAmount(15000, 'JPY', $currencies)['amount'], '15000 JPY is 100 USD');

    $gbpDefault = [
        ['id' => 1, 'code' => 'GBP', 'rate' => 3.5, 'default' => true],
        ['id' => 2, 'code' => 'USD', 'rate' => 1.27, 'default' => false],
    ];
    eq(127.0, Money::invoiceAmount(100, 'GBP', $gbpDefault)['amount'], 'the default currency is rate 1 whatever is stored');
    $noUsd = [
        ['id' => 1, 'code' => 'GBP', 'rate' => 1, 'default' => true],
        ['id' => 2, 'code' => 'EUR', 'rate' => 1.17, 'default' => false],
    ];
    $eur = Money::invoiceAmount(100, 'GBP', $noUsd);
    eq(['amount' => 117.0, 'amount_currency' => 'EUR'], ['amount' => $eur['amount'], 'amount_currency' => $eur['amount_currency']], 'EUR when USD is not set up');
    eq(null, Money::invoiceAmount(100, 'GBP', [['id' => 1, 'code' => 'GBP', 'rate' => 1, 'default' => true]]), 'no USD or EUR: cannot convert');
    eq(null, Money::invoiceAmount(100, 'GBP', [['id' => 1, 'code' => 'USD', 'rate' => 1, 'default' => true], ['id' => 2, 'code' => 'GBP', 'rate' => 0, 'default' => false]]), 'a zero rate cannot convert');
    eq(null, Money::invoiceAmount(100, 'CHF', $currencies), 'an unknown currency');
    ok(Money::canPay('USD', []) && !Money::canPay('CHF', $currencies), 'canPay');
});

test('money: the amount check (requested_amount with amount_currency, else base_amount in USD)', function () {
    ok(Money::checkReport(['requested_amount' => 49.99, 'amount_currency' => 'USD', 'base_amount' => 49.99], 49.99, 'USD')['ok'], 'USD');
    ok(Money::checkReport(['requested_amount' => 50.00, 'amount_currency' => 'USD', 'base_amount' => 50.00], 49.99, 'USD')['ok'], 'within 0.01');
    ok(!Money::checkReport(['requested_amount' => 50.01, 'amount_currency' => 'USD'], 49.99, 'USD')['ok'], '0.02 off');
    ok(!Money::checkReport(['requested_amount' => 49.99, 'amount_currency' => 'USD', 'base_amount' => 40], 49.99, 'USD')['ok'], 'a USD base_amount that disagrees');
    ok(Money::checkReport(['requested_amount' => 20, 'amount_currency' => 'EUR', 'base_amount' => 21.6], 20, 'EUR')['ok'], 'EUR compares requested_amount');
    ok(!Money::checkReport(['requested_amount' => 20, 'amount_currency' => 'USD', 'base_amount' => 20], 20, 'EUR')['ok'], 'another currency');
    ok(Money::checkReport(['base_amount' => 49.99], 49.99, 'USD')['ok'], 'older answers: base_amount for USD');
    ok(!Money::checkReport(['base_amount' => 21.6], 20, 'EUR')['ok'], 'older answers cannot check EUR');
    ok(!Money::checkReport([], 20, 'USD')['ok'], 'no amount at all');
    ok(!Money::checkReport(['requested_amount' => null, 'amount_currency' => 'USD', 'base_amount' => 10], 20, 'USD')['ok'], 'null requested falls back to base_amount');
});

// ======================================================================
// Gateway module functions
// ======================================================================

test('payvify_MetaData, payvify_config and no refund function', function () {
    $_SESSION['adminid'] = 1;
    $meta = payvify_MetaData();
    eq('Payvify Crypto Payments', $meta['DisplayName'], 'DisplayName');
    eq('1.1', $meta['APIVersion'], 'APIVersion');
    $config = payvify_config();
    eq(['Type' => 'System', 'Value' => 'Pay with crypto'], $config['FriendlyName'], 'FriendlyName (the default Display Name)');
    eq('password', $config['apiKey']['Type'], 'API key is a password field');
    eq('password', $config['webhookSecret']['Type'], 'webhook secret is a password field');
    eq('text', $config['apiBase']['Type'], 'Payvify URL');
    eq('https://payvify.io', $config['apiBase']['Default'], 'Payvify URL default');
    eq('dropdown', $config['coins']['Type'], 'coins dropdown');
    eq(23, count($config['coins']['Options']), 'customer choice and 22 pairs');
    eq('customer', array_keys($config['coins']['Options'])[0], 'customer choice first');
    eq('yesno', $config['debug']['Type'], 'debug yesno');
    eq('textarea', $config['description']['Type'], 'description');
    eq(Settings::DEFAULT_DESCRIPTION, $config['description']['Default'], 'description default');
    eq('System', $config['UsageNotes']['Type'], 'usage notes');
    contains('https://billing.example.com/modules/gateways/callback/payvify.php', $config['UsageNotes']['Value'], 'the webhook address is shown');
    contains('Test connection', $config['UsageNotes']['Value'], 'Test connection is offered');
    contains('Invoices in USD and EUR are sent as they are.', $config['UsageNotes']['Value'], 'currency notes');
    contains('GBP to USD', $config['UsageNotes']['Value'], 'converted currencies are listed');
    ok(!function_exists('payvify_refund'), 'refunds are not offered (the merchant refunds from the wallet)');
    eq([], fake_requests(), 'the settings page makes no API call');
});

test('usage notes show what to fix and currencies that cannot be paid', function () {
    set_params(['apiKey' => 'nope', 'systemurl' => 'http://billing.example.com/']);
    seed([
        ['id' => 1, 'code' => 'JPY', 'rate' => '1', 'default' => 1],
        ['id' => 2, 'code' => 'CHF', 'rate' => '0.006', 'default' => 0],
    ]);
    $notes = payvify_config()['UsageNotes']['Value'];
    contains('The API key does not have the expected format', $notes, 'a key problem');
    contains('does not use https', $notes, 'an http System URL');
    contains('Invoices in JPY, CHF cannot be paid with Payvify', $notes, 'currencies without a rate to USD or EUR');
});

test('payvify_link: a form that posts the invoice id and a signed token, no API call', function () {
    make_invoice(101, 1, 25.00);
    $html = payvify_link(base_params(['invoiceid' => 101, 'langpaynow' => 'Pay Now', 'amount' => '25.00', 'currency' => 'USD']));
    contains('<form method="post" action="https://billing.example.com/modules/gateways/payvify/pay.php"', $html, 'posts to pay.php');
    contains('name="invoiceid" value="101"', $html, 'invoice id');
    contains('name="token" value="' . Security::linkToken('pay', 101, SECRET) . '"', $html, 'signed token');
    contains('>Pay Now</button>', $html, 'the WHMCS Pay Now label');
    contains('the payment goes straight to the merchant&#039;s wallet.', $html, 'the default description, escaped');
    eq(1, substr_count($html, '<form'), 'one form (WHMCS submits it after checkout)');
    eq([], fake_requests(), 'no invoice is created on a page view');
    eq([], rows_for(101), 'nothing stored');

    $html = payvify_link(base_params(['invoiceid' => 101, 'description' => 'Pay <b>now</b> & "quick"']));
    contains('Pay now &amp; &quot;quick&quot;', $html, 'a custom description is plain text and escaped');
});

test('payvify_link: unavailable when the settings are incomplete or the currency cannot be converted', function () {
    make_invoice(102, 1, 25.00);
    $html = payvify_link(base_params(['invoiceid' => 102, 'apiKey' => '']));
    contains(Payments::MSG_UNAVAILABLE, $html, 'no key');
    ok(strpos($html, '<form') === false, 'no form');
    seed([['id' => 1, 'code' => 'JPY', 'rate' => '1', 'default' => 1]]);
    make_invoice(103, 1, 2500);
    $html = payvify_link(base_params(['invoiceid' => 103]));
    contains('Crypto payment is not available for invoices in JPY.', $html, 'JPY without a USD or EUR rate');
    ok(strpos($html, '<form') === false, 'no form');
});

test('payvify_link: a message from pay.php is shown once', function () {
    make_invoice(104, 1, 25.00);
    Entry::putFlash(Entry::flashData(104, 'error', Payments::MSG_START_FAILED));
    $first = payvify_link(base_params(['invoiceid' => 104]));
    contains('alert alert-danger', $first, 'error style');
    contains('We could not start the crypto payment. Please try again or choose another payment method.', $first, 'the message');
    $second = payvify_link(base_params(['invoiceid' => 104]));
    ok(strpos($second, 'We could not start') === false, 'shown only once');
    Entry::putFlash(Entry::flashData(999, 'error', 'other invoice'));
    ok(strpos(payvify_link(base_params(['invoiceid' => 104])), 'other invoice') === false, 'not on another invoice');
});

// ======================================================================
// Pay now (pay.php)
// ======================================================================

test('pay: creates the invoice with the exact body and headers, stores it and redirects', function () {
    make_invoice(201, 1, 49.99, 'Unpaid', ['invoicenum' => 'INV-2026-0042']);
    $decision = click_pay(201);
    $posts = fake_posts();
    eq(1, count($posts), 'one POST');
    $req = $posts[0];
    eq('/api/v1/invoices', $req['path'], 'path');
    eq(API_KEY, $req['key'], 'X-Payvify-Key');
    eq('Payvify-WHMCS/1.0.0', $req['user_agent'], 'User-Agent');
    contains('application/json', (string) $req['content_type'], 'Content-Type');
    $body = $req['body'];
    eq(49.99, $body['amount'], 'amount as a JSON number');
    contains('"amount":49.99', $req['raw'], 'amount is not a string');
    eq('USD', $body['amount_currency'], 'amount_currency');
    eq('201', $body['order_id'], 'order_id is the invoice id as a string');
    eq('Invoice #INV-2026-0042 at Tom & Jerry Hosting', $body['description'], 'description');
    eq('https://billing.example.com/modules/gateways/callback/payvify.php', $body['callback_url'], 'callback_url');
    eq('https://billing.example.com/modules/gateways/payvify/return.php?invoiceid=201&token=' . Security::linkToken('return', 201, SECRET), $body['success_url'], 'success_url');
    eq(['platform' => 'whmcs', 'platform_version' => '8.13.1-release.1', 'plugin_version' => '1.0.0', 'order_ref' => 'INV-2026-0042', 'store_url' => SYSTEM_URL], $body['metadata'], 'metadata');
    ok(!array_key_exists('network', $body) && !array_key_exists('currency', $body), 'the customer chooses: no network or currency');

    $row = latest_row(201);
    eq(PAY_BASE . $row['payvify_invoice_id'], $decision['redirect'], 'redirect to payment_url');
    eq(null, $decision['flash'], 'no message');
    eq('pending', $row['status'], 'status');
    eq(49.99, (float) $row['amount'], 'amount');
    eq('USD', $row['amount_currency'], 'amount_currency');
    eq(1.0, (float) $row['rate'], 'rate');
    eq(49.99, (float) $row['invoice_amount'], 'invoice_amount');
    eq('USD', $row['invoice_currency'], 'invoice_currency');
    ok(Store::toUnix($row['expires_at']) > time() + 25 * 60, 'expires_at from the answer');
    ok(isset(\PayvifyTest\Schema::$created['mod_payvify_invoices']), 'the table was created with Capsule');
    foreach (['whmcs_invoice_id', 'payvify_invoice_id', 'payment_url', 'expires_at', 'amount', 'amount_currency', 'rate', 'status', 'tx_hash', 'created_at'] as $column) {
        ok(in_array($column, \PayvifyTest\Schema::$created['mod_payvify_invoices'], true), 'column ' . $column);
    }
});

test('pay: one network and coin pair sends network and currency', function () {
    set_params(['coins' => 'tron:USDT']);
    make_invoice(202, 1, 10);
    click_pay(202);
    $body = fake_posts()[0]['body'];
    eq('tron', $body['network'], 'network');
    eq('USDT', $body['currency'], 'currency');
});

test('pay: an open invoice for the same balance is reused, never created twice', function () {
    make_invoice(203, 1, 30);
    $first = click_pay(203);
    $second = click_pay(203);
    eq(1, count(fake_posts()), 'one invoice created');
    eq($first['redirect'], $second['redirect'], 'same payment page');
    eq(1, count(rows_for(203)), 'one row');
    eq(1, count(fake_gets()), 'the open invoice was checked once before reuse');
});

test('pay: an invoice that expired is noted and replaced', function () {
    make_invoice(204, 1, 30);
    click_pay(204);
    $old = latest_row(204);
    fake_set_invoice($old['payvify_invoice_id'], ['status' => 'expired']);
    $decision = click_pay(204);
    eq(2, count(fake_posts()), 'a new invoice');
    $rows = rows_for(204);
    eq('pending', $rows[0]['status'], 'the new one is pending');
    eq('expired', $rows[1]['status'], 'the old one is expired');
    eq(PAY_BASE . $rows[0]['payvify_invoice_id'], $decision['redirect'], 'redirect to the new one');
    contains('Payvify invoice expired without payment', activity_text(), 'expiry note');
});

test('pay: a changed balance gets a new invoice and the old one is superseded', function () {
    make_invoice(205, 1, 50);
    click_pay(205);
    add_transaction(205, 20, 'bank-1');
    click_pay(205);
    $posts = fake_posts();
    eq(2, count($posts), 'two invoices');
    eq(30.0, (float) $posts[1]['body']['amount'], 'the new one asks for the balance');
    $rows = rows_for(205);
    eq('pending', $rows[0]['status'], 'new');
    eq('superseded', $rows[1]['status'], 'old');
    eq(30.0, (float) $rows[0]['invoice_amount'], 'new invoice_amount');
});

test('pay: an invoice already confirming is never replaced', function () {
    make_invoice(206, 1, 50);
    $first = click_pay(206);
    $row = latest_row(206);
    fake_set_invoice($row['payvify_invoice_id'], ['status' => 'confirming', 'network' => 'bitcoin', 'currency' => 'BTC', 'pay_amount' => '0.00052']);
    add_transaction(206, 5, 'bank-2');
    $second = click_pay(206);
    eq(1, count(fake_posts()), 'no new invoice');
    eq($first['redirect'], $second['redirect'], 'back to the same payment page');
    eq('confirming', latest_row(206)['status'], 'the row is confirming');
    eq('BTC', latest_row(206)['coin'], 'the coin is stored');
});

test('pay: paid at Payvify while the webhook was blocked: recorded on the next click', function () {
    make_invoice(207, 1, 40);
    click_pay(207);
    $row = latest_row(207);
    fake_pay($row['payvify_invoice_id']);
    $decision = click_pay(207);
    eq(SYSTEM_URL . 'viewinvoice.php?id=207&paymentsuccess=true', $decision['redirect'], 'back to the paid invoice');
    eq('Paid', invoice_status(207), 'the invoice is paid');
    eq(1, count($GLOBALS['whmcs_payments']), 'one payment');
    eq(1, count(fake_posts()), 'no new invoice');
});

test('pay: Payvify errors give the client a short message and log the status and error', function () {
    make_invoice(208, 1, 10);
    fake_config(['create_status' => 400, 'create_error' => 'No payout address is set for any enabled coin.']);
    $decision = click_pay(208);
    eq(SYSTEM_URL . 'viewinvoice.php?id=208', $decision['redirect'], 'back to the invoice');
    eq(Payments::MSG_START_FAILED, $decision['flash']['message'], 'the client message');
    eq('error', $decision['flash']['type'], 'error style');
    contains('HTTP 400: No payout address is set for any enabled coin.', activity_text(), 'status and error for the admin');
    eq(['Error'], gateway_statuses(), 'gateway log');
    eq([], rows_for(208), 'nothing stored');

    fake_config(['create_status' => 201, 'create_drop' => ['payment_url']]);
    $decision = click_pay(208);
    eq(Payments::MSG_START_FAILED, $decision['flash']['message'], 'an answer without payment_url');
    contains('no valid invoice_id or payment_url', activity_text(), 'logged');

    set_params(['apiBase' => CLOSED_URL]);
    $decision = click_pay(208);
    eq(Payments::MSG_START_FAILED, $decision['flash']['message'], 'Payvify unreachable');
    contains('Payvify could not be reached', activity_text(), 'logged');
});

test('pay: other currencies are converted with the WHMCS rates and the rate is stored', function () {
    make_invoice(209, 3, 79.00);
    click_pay(209);
    $body = fake_posts()[0]['body'];
    eq(100.0, (float) $body['amount'], '79.00 GBP at 0.79 is 100.00 USD');
    eq('USD', $body['amount_currency'], 'sent in USD');
    eq('GBP', $body['metadata']['invoice_currency'], 'the invoice currency is in the metadata');
    eq('79.00', $body['metadata']['invoice_amount'], 'and the invoice amount');
    $row = latest_row(209);
    ok(abs((float) $row['rate'] - 1 / 0.79) < 1e-9, 'the rate is stored');
    eq('GBP', $row['invoice_currency'], 'invoice currency');
    eq(79.0, (float) $row['invoice_amount'], 'invoice amount');

    make_invoice(210, 2, 20.00);
    click_pay(210);
    $body = fake_posts()[1]['body'];
    eq('EUR', $body['amount_currency'], 'EUR is sent as it is');
    eq(20.0, (float) $body['amount'], 'EUR amount');
    eq(1.0, (float) latest_row(210)['rate'], 'no conversion');

    make_invoice(211, 5, 12.00);
    click_pay(211);
    eq('USD', fake_posts()[2]['body']['amount_currency'], 'a client with currency 0 uses the default currency');
});

test('pay: a currency that cannot be converted is refused before any API call', function () {
    seed([['id' => 1, 'code' => 'JPY', 'rate' => '1', 'default' => 1]]);
    make_invoice(212, 1, 2500);
    $decision = click_pay(212);
    eq('Crypto payment is not available for invoices in JPY. Please choose another payment method.', $decision['flash']['message'], 'the client message');
    eq([], fake_requests(), 'no API call');
    contains('cannot be converted to USD or EUR', activity_text(), 'admin notice');
});

test('pay: refused without the signed token or a POST, and for invoices that are not unpaid', function () {
    make_invoice(213, 1, 10);
    $decision = Entry::decidePay(platform(), 'POST', ['invoiceid' => '213', 'token' => str_repeat('0', 64)], [], time());
    contains('out of date', $decision['flash']['message'], 'a wrong token');
    $decision = Entry::decidePay(platform(), 'POST', ['invoiceid' => '213'], [], time());
    contains('out of date', $decision['flash']['message'], 'no token');
    $decision = Entry::decidePay(platform(), 'GET', [], ['invoiceid' => '213'], time());
    eq(SYSTEM_URL . 'viewinvoice.php?id=213', $decision['redirect'], 'a GET only shows the invoice');
    $decision = Entry::decidePay(platform(), 'POST', ['invoiceid' => '21x3', 'token' => 'x'], [], time());
    eq(SYSTEM_URL . 'clientarea.php?action=invoices', $decision['redirect'], 'a bad invoice id');
    eq([], fake_requests(), 'no API call so far');

    make_invoice(214, 1, 10, 'Paid');
    eq(SYSTEM_URL . 'viewinvoice.php?id=214&paymentsuccess=true', click_pay(214)['redirect'], 'a paid invoice');
    make_invoice(215, 1, 10, 'Cancelled');
    eq(Payments::MSG_NOT_PAYABLE, click_pay(215)['flash']['message'], 'a cancelled invoice');
    make_invoice(216, 1, 10, 'Draft');
    eq(Payments::MSG_NOT_PAYABLE, click_pay(216)['flash']['message'], 'a draft');
    make_invoice(217, 1, 0.05);
    contains('too small', click_pay(217)['flash']['message'], 'below 0.10');
    set_params(['apiKey' => 'pvf_live_bad']);
    make_invoice(218, 1, 10);
    eq(Payments::MSG_UNAVAILABLE, click_pay(218)['flash']['message'], 'incomplete settings');
    set_params(['type' => '']);
    $decision = Entry::decidePay(platform(), 'POST', ['invoiceid' => '218', 'token' => Security::linkToken('pay', 218, SECRET)], [], time());
    eq(Payments::MSG_UNAVAILABLE, $decision['flash']['message'], 'gateway not active');
    eq([], fake_requests(), 'never an API call');
});

test('pay: an unexpected expiry without expires_at and a payment page on http are handled', function () {
    make_invoice(219, 1, 10);
    fake_config(['create_drop' => ['expires_at']]);
    click_pay(219);
    $row = latest_row(219);
    ok(abs(Store::toUnix($row['expires_at']) - (time() + 1800)) < 5, 'expires_at defaults to 30 minutes');
    fake_config(['create_drop' => [], 'payment_url_base' => 'http://evil.example/pay/']);
    make_invoice(220, 1, 10);
    eq(Payments::MSG_START_FAILED, click_pay(220)['flash']['message'], 'an http payment page on another host is refused');
});

test('pay: an invoice about to expire is replaced; the request names it, so Payvify cannot hand it back', function () {
    make_invoice(221, 1, 30);
    $first = click_pay(221);
    $old = latest_row(221);
    $soon = time() + 60;
    fake_set_invoice($old['payvify_invoice_id'], ['expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', $soon)]);
    Store::update($old['id'], ['expires_at' => Store::time($soon)], time());
    $second = click_pay(221);
    $posts = fake_posts();
    eq(2, count($posts), 'a new invoice');
    ok(!isset($posts[0]['body']['metadata']['replaces_invoice']), 'a first invoice replaces nothing');
    eq($old['payvify_invoice_id'], $posts[1]['body']['metadata']['replaces_invoice'], 'names the invoice it replaces');
    ok($first['redirect'] !== $second['redirect'], 'a new payment page');
    ok(Store::toUnix(latest_row(221)['expires_at']) > time() + 1500, 'with a full payment window');
    eq('superseded', rows_for(221)[1]['status'], 'the old one is superseded, still recognised if paid');
});

test('pay: a repeated click whose answer was lost gets the same invoice back (200) and stores it once', function () {
    make_invoice(222, 1, 30);
    $first = click_pay(222);
    $row = latest_row(222);
    // The answer never reached WHMCS: no row. The client clicks again; the request is the same.
    \WHMCS\Database\Capsule::table('mod_payvify_invoices')->where('whmcs_invoice_id', 222)->delete();
    $second = click_pay(222);
    eq($first['redirect'], $second['redirect'], 'the same payment page');
    eq(1, count(rows_for(222)), 'one row');
    eq($row['payvify_invoice_id'], latest_row(222)['payvify_invoice_id'], 'the same invoice');
    eq(fake_posts()[0]['raw'], fake_posts()[1]['raw'], 'the same request both times');
});

test('pay: a 200 with an invoice this WHMCS invoice already has reuses its row', function () {
    make_invoice(223, 1, 30);
    $first = click_pay(223);
    $row = latest_row(223);
    $soon = time() + 60;
    fake_set_invoice($row['payvify_invoice_id'], ['expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', $soon)]);
    Store::update($row['id'], ['expires_at' => Store::time($soon)], time());
    // Payvify hands back that same invoice (it ignores the replacement).
    fake_config(['create_answer' => ['status' => 200, 'body' => ['invoice_id' => $row['payvify_invoice_id'], 'order_id' => '223', 'status' => 'pending', 'payment_url' => PAY_BASE . $row['payvify_invoice_id'], 'expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', $soon)]]]);
    $second = click_pay(223);
    eq($first['redirect'], $second['redirect'], 'sent to it');
    eq(1, count(rows_for(223)), 'no second row');
    eq('pending', latest_row(223)['status'], 'still pending');
});

test('pay: an answer for another invoice or another installation is never stored', function () {
    make_invoice(224, 1, 30);
    $answer = ['invoice_id' => 'inv_0123456789abcdef0123', 'order_id' => '999', 'status' => 'pending', 'payment_url' => PAY_BASE . 'inv_0123456789abcdef0123', 'expires_at' => gmdate('Y-m-d\TH:i:s.000\Z', time() + 1800)];
    fake_config(['create_answer' => ['status' => 200, 'body' => $answer]]);
    $decision = click_pay(224);
    eq(Payments::MSG_START_FAILED, $decision['flash']['message'], 'another invoice: refused');
    contains('it is the invoice of order 999, not 224', activity_text(), 'logged');
    contains('must use its own Payvify store and API key', activity_text(), 'what to do');
    $answer['order_id'] = '224';
    $answer['metadata'] = ['platform' => 'whmcs', 'order_ref' => '224', 'store_url' => 'https://other-billing.example/'];
    fake_config(['create_answer' => ['status' => 200, 'body' => $answer]]);
    eq(Payments::MSG_START_FAILED, click_pay(224)['flash']['message'], 'another installation: refused');
    contains('its store_url is https://other-billing.example/', activity_text(), 'store named');
    eq([], rows_for(224), 'nothing stored');
    $answer['metadata']['store_url'] = SYSTEM_URL;
    fake_config(['create_answer' => ['status' => 200, 'body' => $answer]]);
    eq(PAY_BASE . 'inv_0123456789abcdef0123', click_pay(224)['redirect'], 'this installation and invoice: accepted');
});

// ======================================================================
// Webhook
// ======================================================================

/** Creates a WHMCS invoice and its Payvify invoice; returns the row. */
function started(int $invoiceId, int $userId, float $total): array
{
    make_invoice($invoiceId, $userId, $total);
    click_pay($invoiceId);

    return latest_row($invoiceId);
}

test('webhook: a paid webhook records the payment once, in the invoice currency, with the tx hash', function () {
    $row = started(301, 1, 49.99);
    $reply = signed_webhook(webhook_body($row));
    eq(200, $reply['status'], 'status');
    eq(['ok' => true, 'result' => 'applied'], $reply['body'], 'body');
    eq([['invoiceid' => 301, 'transid' => tx_hash(), 'amount' => 49.99, 'fee' => 0, 'gateway' => 'payvify']], $GLOBALS['whmcs_payments'], 'addInvoicePayment');
    eq('Paid', invoice_status(301), 'invoice paid');
    $row = latest_row(301);
    eq('paid', $row['status'], 'row paid');
    eq(tx_hash(), $row['tx_hash'], 'tx hash stored');
    eq('base', $row['network'], 'network stored');
    eq('USDC', $row['coin'], 'coin stored');
    $note = 'Payvify payment confirmed: 49.99 USDC on Base. Transaction: ' . tx_hash();
    $last = end($GLOBALS['whmcs_gateway_log']);
    eq('Success', $last['status'], 'gateway log status');
    eq($note, $last['data']['result'], 'gateway log note');
    eq('Pay with crypto', $last['gateway'], 'logged under the gateway name');
    contains($note, activity_text(), 'activity log note');

    $again = signed_webhook(webhook_body($row));
    eq(200, $again['status'], 'a second delivery answers 200');
    eq('already_applied', $again['body']['result'], 'idempotent');
    eq(1, count($GLOBALS['whmcs_payments']), 'still one payment');
});

test('webhook: missing or wrong signature answers 401 before anything is read', function () {
    $row = started(302, 1, 10);
    Query::$log = [];
    $GLOBALS['whmcs_gateway_log'] = [];
    $raw = json_encode(webhook_body($row));
    eq(401, send_webhook($raw, null)['status'], 'missing header');
    eq(401, send_webhook($raw, '')['status'], 'empty header');
    eq(401, send_webhook($raw, 'sha256=' . str_repeat('0', 64))['status'], 'wrong signature');
    eq(401, send_webhook($raw, Security::sign($raw, 'whsec_' . str_repeat('3', 48)))['status'], 'signed with another secret');
    eq(401, send_webhook($raw . ' ', Security::sign($raw, SECRET))['status'], 'a changed body');
    eq(401, send_webhook('not json', null)['status'], 'malformed and unsigned is a 401, not a 400');
    eq([], Query::$log, 'no database work before the signature check');
    eq([], $GLOBALS['whmcs_gateway_log'], 'nothing written to the gateway log');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
    eq('Unpaid', invoice_status(302), 'invoice unchanged');
});

test('webhook: malformed JSON, missing or stale timestamp answer 400', function () {
    $row = started(303, 1, 10);
    $raw = 'not json';
    eq(400, send_webhook($raw, Security::sign($raw, SECRET))['status'], 'malformed JSON');
    $raw = '"a string"';
    eq(400, send_webhook($raw, Security::sign($raw, SECRET))['status'], 'JSON that is not an object');
    $body = webhook_body($row);
    unset($body['timestamp']);
    eq(400, signed_webhook($body)['status'], 'missing timestamp');
    eq(400, signed_webhook(webhook_body($row, ['timestamp' => 'soon']))['status'], 'invalid timestamp');
    eq(400, signed_webhook(webhook_body($row, ['timestamp' => gmdate('Y-m-d\TH:i:s\Z', time() - 16 * 60)]))['status'], 'stale');
    eq(400, signed_webhook(webhook_body($row, ['timestamp' => gmdate('Y-m-d\TH:i:s\Z', time() + 16 * 60)]))['status'], 'too far ahead');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
    eq(200, signed_webhook(webhook_body($row, ['timestamp' => gmdate('Y-m-d\TH:i:s\Z', time() - 14 * 60)]))['status'], '14 minutes old is accepted');
});

test('webhook: an invoice_id that is not the stored one answers 400', function () {
    $row = started(304, 1, 10);
    started(305, 1, 10);
    eq(400, signed_webhook(webhook_body($row, ['invoice_id' => 'inv_ffffffffffffffffffff']))['status'], 'unknown Payvify invoice');
    eq(400, signed_webhook(webhook_body($row, ['order_id' => '305']))['status'], 'the invoice of another order');
    eq(400, signed_webhook(webhook_body($row, ['order_id' => '']))['status'], 'no order_id');
    eq(400, signed_webhook(webhook_body($row, ['order_id' => '30 4']))['status'], 'a malformed order_id');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
});

test('webhook: an amount mismatch is only noted for review (200), the invoice is unchanged', function () {
    $row = started(306, 1, 49.99);
    $reply = signed_webhook(webhook_body($row, ['requested_amount' => 48.99, 'base_amount' => 48.99]));
    eq(200, $reply['status'], '200');
    eq('review', $reply['body']['result'], 'review');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
    eq('Unpaid', invoice_status(306), 'still unpaid');
    $stored = latest_row(306);
    eq('review', $stored['status'], 'row flagged');
    contains('does not match', (string) $stored['note'], 'reason stored');
    contains('needs a manual review', activity_text(), 'activity note');
    contains('Payvify reports 48.99 USD, the amount asked for was 49.99 USD.', activity_text(), 'the amounts');
    eq(['Review needed'], array_values(array_filter(gateway_statuses(), static function ($s) {
        return $s === 'Review needed';
    })), 'gateway log');
    $notes = count($GLOBALS['whmcs_activity_log']);
    $later = signed_webhook(webhook_body($row));
    eq('review', $later['body']['result'], 'a later delivery does not record it automatically');
    eq([], $GLOBALS['whmcs_payments'], 'still no payment');
    eq($notes, count($GLOBALS['whmcs_activity_log']), 'and adds no second note');
});

test('webhook: EUR invoices compare requested_amount in EUR; without it the payment waits for review', function () {
    $row = started(307, 2, 20.00);
    eq('EUR', $row['amount_currency'], 'EUR invoice');
    $reply = signed_webhook(webhook_body($row, ['amount_currency' => 'EUR', 'requested_amount' => 20.00, 'base_amount' => 21.60, 'currency' => 'EURC', 'pay_amount' => '20.00']));
    eq('applied', $reply['body']['result'], 'applied');
    eq(20.0, $GLOBALS['whmcs_payments'][0]['amount'], 'recorded in EUR');

    $row = started(308, 2, 20.00);
    $body = webhook_body($row, ['base_amount' => 21.60]);
    unset($body['requested_amount'], $body['amount_currency']);
    eq('review', signed_webhook($body)['body']['result'], 'only a USD base_amount: review');
});

test('webhook: a converted invoice is checked in USD and recorded in the invoice currency', function () {
    $row = started(309, 3, 79.00);
    $reply = signed_webhook(webhook_body($row, ['requested_amount' => 100.00, 'base_amount' => 100.00, 'amount_currency' => 'USD']));
    eq('applied', $reply['body']['result'], 'applied');
    eq(79.0, $GLOBALS['whmcs_payments'][0]['amount'], '79.00 GBP recorded');
    eq('Paid', invoice_status(309), 'paid');
});

test('webhook: expired adds a note and leaves the invoice unpaid; pending and confirming change nothing', function () {
    $row = started(310, 1, 10);
    $reply = signed_webhook(webhook_body($row, ['status' => 'expired', 'event' => 'invoice.expired', 'tx_hash' => null]));
    eq(200, $reply['status'], '200');
    eq('expired', $reply['body']['result'], 'expired');
    eq('Unpaid', invoice_status(310), 'still unpaid');
    eq('expired', latest_row(310)['status'], 'row expired');
    contains('Payvify invoice expired without payment', activity_text(), 'note');
    $notes = count($GLOBALS['whmcs_activity_log']);
    signed_webhook(webhook_body($row, ['status' => 'expired', 'tx_hash' => null]));
    eq($notes, count($GLOBALS['whmcs_activity_log']), 'one note only');

    $row = started(311, 1, 10);
    $before = count($GLOBALS['whmcs_activity_log']);
    eq('pending', signed_webhook(webhook_body($row, ['status' => 'pending', 'tx_hash' => null]))['body']['result'], 'pending');
    eq('confirming', signed_webhook(webhook_body($row, ['status' => 'confirming']))['body']['result'], 'confirming');
    eq('confirming', latest_row(311)['status'], 'row confirming');
    eq($before, count($GLOBALS['whmcs_activity_log']), 'no note');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
    eq('ignored', signed_webhook(webhook_body($row, ['status' => 'refunded']))['body']['result'], 'unknown status ignored');
});

test('webhook: a late payment on an expired invoice is still recorded', function () {
    $row = started(312, 1, 10);
    signed_webhook(webhook_body($row, ['status' => 'expired', 'tx_hash' => null]));
    $reply = signed_webhook(webhook_body($row));
    eq('applied', $reply['body']['result'], 'recorded within the grace period');
    eq('Paid', invoice_status(312), 'paid');
});

test('webhook: cancelled or already-paid invoices are noted for review, not paid again', function () {
    $row = started(313, 1, 10);
    \WHMCS\Database\Capsule::table('tblinvoices')->where('id', 313)->update(['status' => 'Cancelled']);
    $reply = signed_webhook(webhook_body($row));
    eq('review', $reply['body']['result'], 'cancelled');
    contains('The invoice is Cancelled', activity_text(), 'the reason');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');

    $row = started(314, 1, 10);
    add_transaction(314, 10, 'bank-3');
    \WHMCS\Database\Capsule::table('tblinvoices')->where('id', 314)->update(['status' => 'Paid']);
    $reply = signed_webhook(webhook_body($row, ['tx_hash' => tx_hash('cd')]));
    eq('review', $reply['body']['result'], 'paid another way');
    contains('already paid when this crypto payment arrived', activity_text(), 'the reason');
    eq([], $GLOBALS['whmcs_payments'], 'no second payment');
});

test('webhook: a transaction id already in WHMCS is not recorded twice', function () {
    $row = started(315, 1, 30);
    add_transaction(315, 10, tx_hash('ef'));
    $reply = signed_webhook(webhook_body($row, ['tx_hash' => tx_hash('ef')]));
    eq('already_applied', $reply['body']['result'], 'already recorded');
    eq([], $GLOBALS['whmcs_payments'], 'addInvoicePayment not called');
    eq('paid', latest_row(315)['status'], 'row closed');
});

test('webhook: when WHMCS cannot record the payment it answers 500 and releases the row for the retry', function () {
    $row = started(316, 1, 10);
    $GLOBALS['whmcs_add_payment_fails'] = true;
    $reply = signed_webhook(webhook_body($row));
    eq(500, $reply['status'], '500 so Payvify retries');
    eq('pending', latest_row(316)['status'], 'row released');
    $GLOBALS['whmcs_add_payment_fails'] = false;
    eq('applied', signed_webhook(webhook_body($row))['body']['result'], 'the retry records it');
    eq(1, count($GLOBALS['whmcs_payments']), 'once');
});

test('webhook: GET is 405, an inactive gateway 503, no secret 401, a huge body 413', function () {
    $row = started(317, 1, 10);
    $raw = json_encode(webhook_body($row));
    eq(405, send_webhook($raw, Security::sign($raw, SECRET), 'GET')['status'], 'GET');
    set_params(['type' => '']);
    eq(503, send_webhook($raw, Security::sign($raw, SECRET))['status'], 'inactive');
    set_params(['webhookSecret' => '']);
    eq(401, send_webhook($raw, Security::sign($raw, ''))['status'], 'no secret configured');
    set_params();
    $big = str_repeat(' ', 70000);
    eq(413, send_webhook($big, Security::sign($big, SECRET))['status'], 'too large');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
});

test('webhook: a WHMCS invoice deleted after the payment started stops at checkCbInvoiceID', function () {
    $row = started(318, 1, 10);
    \WHMCS\Database\Capsule::table('tblinvoices')->where('id', 318)->delete();
    throws(function () use ($row) {
        signed_webhook(webhook_body($row));
    }, HarnessExit::class, 'checkCbInvoiceID stops the script');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
});

test('webhook: a payment on a replaced invoice is still recorded for what it asked', function () {
    make_invoice(319, 1, 50);
    click_pay(319);
    $old = latest_row(319);
    add_transaction(319, 20, 'bank-4');
    click_pay(319);
    eq('superseded', Store::find($old['id'])['status'], 'the first one is superseded');
    $reply = signed_webhook(webhook_body($old));
    eq('applied', $reply['body']['result'], 'recorded');
    eq(50.0, $GLOBALS['whmcs_payments'][0]['amount'], 'for the 50.00 it asked');
    contains('balance of invoice #319 changed', activity_text(), 'the admin is told the balance changed');
});

test('webhook: a paid report without a usable tx hash waits for review', function () {
    $row = started(320, 1, 10);
    eq('review', signed_webhook(webhook_body($row, ['tx_hash' => '']))['body']['result'], 'empty');
    $row = started(321, 1, 10);
    eq('review', signed_webhook(webhook_body($row, ['tx_hash' => "0xab'; DROP TABLE x"]))['body']['result'], 'not a hash');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
});

test('webhook: the 200 answer can go out once the payment is claimed, before WHMCS records it', function () {
    $row = started(322, 1, 10);
    $calls = [];
    $GLOBALS['whmcs_before_payment'] = function () use (&$calls) {
        $calls[] = 'addInvoicePayment';
    };
    $raw = json_encode(webhook_body($row));
    $reply = \Payvify\Whmcs\Webhook::handle('POST', $raw, Security::sign($raw, SECRET), platform(), time(), null, function (array $early) use (&$calls) {
        $calls[] = 'answer ' . $early['status'] . ' ' . $early['body']['result'];
        eq('paid', latest_row(322)['status'], 'the row is claimed before the early answer');
        eq([], $GLOBALS['whmcs_payments'], 'nothing recorded yet');
    });
    unset($GLOBALS['whmcs_before_payment']);
    eq(['answer 200 applied', 'addInvoicePayment'], $calls, 'answer first, then record');
    eq('applied', $reply['body']['result'], 'the final result agrees');
    $calls = [];
    $again = \Payvify\Whmcs\Webhook::handle('POST', $raw, Security::sign($raw, SECRET), platform(), time(), null, function () use (&$calls) {
        $calls[] = 'answer';
    });
    eq([], $calls, 'no early answer when nothing is recorded');
    eq('already_applied', $again['body']['result'], 'idempotent');
});

/** Runs stop-child.php against a file-backed store; returns its exit code. */
function run_stopping_child(string $dbFile, array $row, array $report, string $exitAt): int
{
    global $pkg;
    $process = proc_open([PHP_BINARY, __DIR__ . '/stop-child.php'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, [
        'PAYVIFY_HARNESS_DB' => $dbFile,
        'PAYVIFY_PKG' => $pkg,
        'PAYVIFY_PARAMS' => json_encode($GLOBALS['whmcs_gateway_params']),
        'PAYVIFY_ROW' => json_encode($row),
        'PAYVIFY_REPORT' => json_encode($report),
        'PAYVIFY_EXIT_AT' => $exitAt,
    ]);
    $out = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $code = proc_close($process);
    ok(strpos($out, 'addInvoicePayment returned') === false, 'the child stopped inside addInvoicePayment: ' . $out);

    return $code;
}

test('recording: when PHP stops inside addInvoicePayment the claim is released and the next check records it once', function () {
    foreach (['before', 'after'] as $exitAt) {
        $dbFile = sys_get_temp_dir() . '/payvify-whmcs-stop-' . getmypid() . '-' . $exitAt . '.json';
        @unlink($dbFile);
        file_put_contents($dbFile, '{}');
        Db::$file = $dbFile;
        try {
            seed();
            Store::resetCache();
            $row = started(910, 1, 10);
            fake_pay($row['payvify_invoice_id']);
            $report = fake_invoice($row['payvify_invoice_id']);
            eq(3, run_stopping_child($dbFile, $row, $report, $exitAt), $exitAt . ': the child exited inside WHMCS');
            eq('pending', Store::find($row['id'])['status'], $exitAt . ': the claim was released by the shutdown handler');
            $recorded = count(Db::rows('tblaccounts'));
            eq($exitAt === 'after' ? 1 : 0, $recorded, $exitAt . ': what WHMCS had recorded');
            $summary = Poller::run(platform(), payments(), time() + 300);
            eq(1, $summary['checked'], $exitAt . ': checked again');
            eq('paid', Store::find($row['id'])['status'], $exitAt . ': closed');
            eq(1, count(Db::rows('tblaccounts')), $exitAt . ': exactly one payment in WHMCS');
            eq('Paid', invoice_status(910), $exitAt . ': invoice paid');
        } finally {
            Db::$file = null;
            @unlink($dbFile);
            @unlink($dbFile . '.lock');
        }
    }
});

test('settings notes never recurse, and an inactive module is quiet everywhere', function () {
    $GLOBALS['whmcs_gateway_reenters'] = true;
    $config = payvify_config();
    unset($GLOBALS['whmcs_gateway_reenters']);
    contains('callback/payvify.php', $config['UsageNotes']['Value'], 'notes built once');

    $GLOBALS['whmcs_gateway_throws'] = true;
    eq([], \Payvify\Whmcs\Platform::gatewayParams(), 'an exception from WHMCS means not active');
    eq(null, Poller::runFromCron(time()), 'the cron check does nothing');
    harness_run_hook('AfterCronJob', []);
    eq('', harness_run_hook('AdminInvoicesControlsOutput', ['invoiceid' => 1])[0], 'no admin panel');
    contains('Payments are also checked', payvify_config()['UsageNotes']['Value'], 'the notes still render');
    unset($GLOBALS['whmcs_gateway_throws']);
    eq([], $GLOBALS['whmcs_activity_log'], 'nothing logged');
});

// ======================================================================
// Return page (return.php)
// ======================================================================

test('return: checks Payvify, records the payment and shows the invoice as paid', function () {
    $row = started(401, 1, 15);
    fake_pay($row['payvify_invoice_id']);
    $get = ['invoiceid' => '401', 'token' => Security::linkToken('return', 401, SECRET)];
    $decision = Entry::decideReturn(platform(), $get, time());
    eq(SYSTEM_URL . 'viewinvoice.php?id=401&paymentsuccess=true', $decision['redirect'], 'paid');
    eq(1, count($GLOBALS['whmcs_payments']), 'recorded');
    $gets = count(fake_gets());
    $decision = Entry::decideReturn(platform(), $get, time());
    eq(SYSTEM_URL . 'viewinvoice.php?id=401&paymentsuccess=true', $decision['redirect'], 'still paid');
    eq($gets, count(fake_gets()), 'a recorded invoice is not checked again');
});

test('return: a wrong token only shows the invoice; pending and confirming explain the wait', function () {
    $row = started(402, 1, 15);
    $before = count(fake_gets());
    $decision = Entry::decideReturn(platform(), ['invoiceid' => '402', 'token' => Security::linkToken('pay', 402, SECRET)], time());
    eq(SYSTEM_URL . 'viewinvoice.php?id=402', $decision['redirect'], 'invoice page');
    eq($before, count(fake_gets()), 'no API call with a wrong token');
    $get = ['invoiceid' => '402', 'token' => Security::linkToken('return', 402, SECRET)];
    contains('has not arrived yet', Entry::decideReturn(platform(), $get, time())['flash']['message'], 'pending');
    fake_set_invoice($row['payvify_invoice_id'], ['status' => 'confirming']);
    contains('waiting for network confirmations', Entry::decideReturn(platform(), $get, time())['flash']['message'], 'confirming');
    eq('Unpaid', invoice_status(402), 'not paid');
});

// ======================================================================
// Cron status check (includes/hooks/payvify_poll.php)
// ======================================================================

test('poll: records payments the webhook missed, once, and keeps checking the others', function () {
    $paid = started(501, 1, 12);
    $open = started(502, 1, 13);
    fake_pay($paid['payvify_invoice_id']);
    $now = time() + 300;
    $summary = Poller::run(platform(), payments(), $now);
    eq(2, $summary['checked'], 'two checked');
    eq(1, $summary['applied'], 'one recorded');
    eq('Paid', invoice_status(501), 'paid');
    eq('Unpaid', invoice_status(502), 'still waiting');
    $summary = Poller::run(platform(), payments(), $now + 300);
    eq(1, $summary['checked'], 'only the open one is checked again');
    eq(1, count($GLOBALS['whmcs_payments']), 'one payment');
    $summary = Poller::run(platform(), payments(), $now + 360);
    eq(0, $summary['checked'], 'not again within 4 minutes');
    ok(in_array('Success', gateway_statuses(), true), 'the payment is in the gateway log');
    eq('poll', $GLOBALS['whmcs_gateway_log'][0]['data']['source'], 'from the cron check');
});

test('poll: at most 20 invoices per run, none older than 48 hours', function () {
    for ($i = 0; $i < 23; $i++) {
        started(510 + $i, 1, 5 + $i);
    }
    $old = latest_row(510);
    Store::update($old['id'], ['created_at' => Store::time(time() - 49 * 3600), 'last_checked_at' => Store::time(time() - 49 * 3600)], time());
    $before = count(fake_gets());
    $summary = Poller::run(platform(), payments(), time() + 300);
    eq(20, $summary['checked'], '20 per run');
    eq($before + 20, count(fake_gets()), '20 GETs');
    $summary = Poller::run(platform(), payments(), time() + 300);
    eq(2, $summary['checked'], 'the rest in the next run, the 49-hour-old one never');
});

test('poll: expired is noted once, a wrong amount goes to review, a foreign answer is ignored', function () {
    $expired = started(601, 1, 10);
    $wrong = started(602, 1, 10);
    $foreign = started(603, 1, 10);
    fake_set_invoice($expired['payvify_invoice_id'], ['status' => 'expired']);
    fake_pay($wrong['payvify_invoice_id'], ['requested_amount' => 9.5, 'base_amount' => 9.5]);
    fake_pay($foreign['payvify_invoice_id'], ['invoice_id' => 'inv_00000000000000000000']);
    $summary = Poller::run(platform(), payments(), time() + 300);
    eq(1, $summary['expired'], 'expired');
    eq(1, $summary['review'], 'review');
    eq(0, $summary['applied'], 'nothing recorded');
    eq('expired', Store::find($expired['id'])['status'], 'row expired');
    eq('review', Store::find($wrong['id'])['status'], 'row review');
    eq('pending', Store::find($foreign['id'])['status'], 'a foreign answer changes nothing');
    eq(1, substr_count(activity_text(), 'Payvify invoice expired without payment'), 'one expiry note');
    Poller::run(platform(), payments(), time() + 4000);
    eq(1, substr_count(activity_text(), 'Payvify invoice expired without payment'), 'still one');
    eq([], $GLOBALS['whmcs_payments'], 'no payment');
});

test('poll: stops after 3 network failures and never throws', function () {
    for ($i = 0; $i < 5; $i++) {
        started(610 + $i, 1, 10);
    }
    set_params(['apiBase' => CLOSED_URL]);
    $now = (int) (floor(time() / 3600) * 3600) + 3600 + 60;
    $summary = Poller::run(platform(), payments(), $now);
    eq(3, $summary['network_failures'], '3 failures');
    eq('Payvify could not be reached', $summary['stopped'], 'stopped');
    contains('could not be reached from this server', activity_text(), 'noted (in the first minutes of the hour)');
});

test('poll: an invoice paid another way is still watched, deleted ones are skipped, redirects are not trusted', function () {
    $row = started(620, 1, 10);
    add_transaction(620, 10, 'bank-5');
    \WHMCS\Database\Capsule::table('tblinvoices')->where('id', 620)->update(['status' => 'Paid']);
    $summary = Poller::run(platform(), payments(), time() + 300);
    eq(1, $summary['checked'], 'still checked');
    eq('pending', Store::find($row['id'])['status'], 'nothing changes while Payvify waits');
    fake_pay($row['payvify_invoice_id']);
    $summary = Poller::run(platform(), payments(), time() + 600);
    eq(1, $summary['review'], 'a second payment for a paid invoice is noted for review');
    contains('already paid when this crypto payment arrived', activity_text(), 'the reason');
    eq([], $GLOBALS['whmcs_payments'], 'not recorded twice');

    $gone = started(622, 1, 10);
    \WHMCS\Database\Capsule::table('tblinvoices')->where('id', 622)->delete();
    $before = count(fake_gets());
    $summary = Poller::run(platform(), payments(), time() + 300);
    eq(1, $summary['skipped'], 'a deleted invoice is skipped');
    eq($before, count(fake_gets()), 'without a GET');

    $row = started(621, 1, 10);
    fake_pay($row['payvify_invoice_id']);
    fake_config(['get_redirect' => true]);
    $summary = Poller::run(platform(), payments(), time() + 300);
    eq(0, $summary['applied'], 'a redirect is not followed');
    eq('Unpaid', invoice_status(621), 'not paid');
});

test('poll: the AfterCronJob hook is registered and runs the check', function () {
    ok(isset($GLOBALS['whmcs_hooks']['AfterCronJob']) && count($GLOBALS['whmcs_hooks']['AfterCronJob']) === 1, 'registered once');
    $row = started(630, 1, 10);
    Store::update($row['id'], ['last_checked_at' => Store::time(time() - 600)], time());
    fake_pay($row['payvify_invoice_id']);
    harness_run_hook('AfterCronJob', []);
    eq('Paid', invoice_status(630), 'paid by the cron hook');
    set_params(['type' => '']);
    eq(null, Poller::runFromCron(time()), 'nothing when the gateway is not active');
    set_params(['apiBase' => 'http://evil.example']);
    eq(null, Poller::runFromCron(time()), 'nothing with an untrusted Payvify URL');
});

// ======================================================================
// Admin
// ======================================================================

test('test connection: 400 valid, 401 invalid key, 403 suspended, anything else unreachable', function () {
    eq('valid', (new ApiClient(FAKE_URL, API_KEY))->testConnection()['result'], '400 means the key works');
    $requests = fake_requests();
    eq('{}', end($requests)['raw'], 'it POSTs {}');
    eq(API_KEY, end($requests)['key'], 'with the key');
    eq('invalid_key', (new ApiClient(FAKE_URL, 'pvf_live_' . str_repeat('1', 48)))->testConnection()['result'], '401');
    eq('suspended', (new ApiClient(FAKE_URL, SUSPENDED_KEY))->testConnection()['result'], '403');
    eq('unreachable', (new ApiClient(CLOSED_URL, API_KEY))->testConnection()['result'], 'no answer');
    $count = count(fake_requests());
    eq('invalid_key', (new ApiClient(FAKE_URL, 'pvf_live_short'))->testConnection()['result'], 'a malformed key');
    eq($count, count(fake_requests()), 'is not sent');
});

test('test connection from the settings page: admin token required, result shown once per request', function () {
    $_SESSION['adminid'] = 7;
    $settings = Settings::fromParams(base_params());
    eq(null, AdminUi::requestedTest($settings, ['payvify_test' => '1', 'payvify_token' => 'x']), 'a wrong token');
    eq([], fake_requests(), 'no request');
    $token = AdminUi::token('test', $settings);
    $get = ['payvify_test' => '1', 'payvify_token' => $token];
    $out = harness_run_hook('AdminAreaHeaderOutput', ['filename' => 'invoices']);
    eq([''], $out, 'only on the gateway settings page');
    $_GET = $get;
    $out = harness_run_hook('AdminAreaHeaderOutput', ['filename' => 'configgateways']);
    contains('Connected. Payvify accepted the API key.', $out[0], 'the notice');
    $notes = payvify_config()['UsageNotes']['Value'];
    contains('Connected. Payvify accepted the API key.', $notes, 'and in the notes');
    contains('configgateways.php?payvify_test=1&amp;payvify_token=' . $token, $notes, 'the link');
    eq(1, count(fake_requests()), 'one request for both');
    $_SESSION['adminid'] = 8;
    AdminUi::resetCache();
    eq(null, AdminUi::requestedTest($settings, $get), 'another admin cannot reuse the token');
});

test('admin invoice panel: lists the Payvify invoices and checks the status on request', function () {
    $_SESSION['adminid'] = 3;
    $row = started(701, 1, 22);
    $html = harness_run_hook('AdminInvoicesControlsOutput', ['invoiceid' => 701])[0];
    contains($row['payvify_invoice_id'], $html, 'the Payvify invoice');
    contains('Waiting for payment', $html, 'status');
    contains('22.00 USD', $html, 'amount');
    contains('Check payment status now', $html, 'the action');
    eq('', harness_run_hook('AdminInvoicesControlsOutput', ['invoiceid' => 799])[0], 'nothing for invoices without Payvify');

    fake_pay($row['payvify_invoice_id']);
    $settings = Settings::fromParams(base_params());
    $html = AdminUi::invoicePanel(701, ['payvify_check' => '1', 'payvify_token' => 'bad'], time());
    eq([], $GLOBALS['whmcs_payments'], 'a bad token does nothing');
    $html = AdminUi::invoicePanel(701, ['payvify_check' => '1', 'payvify_token' => AdminUi::token('check|701', $settings)], time());
    contains('recorded on this invoice', $html, 'the result');
    contains('Paid and recorded', $html, 'the row');
    contains(tx_hash(), $html, 'the transaction');
    eq('Paid', invoice_status(701), 'paid');
    ok(strpos(AdminUi::invoicePanel(701, [], time()), 'Check payment status now') === false, 'nothing left to check');
    eq(1, count($GLOBALS['whmcs_payments']), 'once');
    $html = AdminUi::invoicePanel(701, ['payvify_check' => '1', 'payvify_token' => AdminUi::token('check|702', $settings)], time());
    ok(strpos($html, 'Checked with Payvify') === false, 'a token for another invoice does nothing');
});

test('checkout: Payvify is hidden when the currency cannot be converted or the settings are incomplete', function () {
    $vars = [
        'gateways' => [
            'banktransfer' => ['sysname' => 'banktransfer', 'name' => 'Bank Transfer'],
            'payvify' => ['sysname' => 'payvify', 'name' => 'Pay with crypto'],
        ],
        'currency' => ['id' => 1, 'code' => 'USD'],
    ];
    eq([[]], harness_run_hook('ClientAreaPageCart', $vars), 'USD: no change');
    $vars['currency'] = ['id' => 3, 'code' => 'GBP'];
    eq([[]], harness_run_hook('ClientAreaPageCart', $vars), 'GBP converts: no change');
    seed([['id' => 1, 'code' => 'GBP', 'rate' => '1', 'default' => 1]]);
    $out = harness_run_hook('ClientAreaPageCart', $vars)[0];
    eq(['banktransfer'], array_keys($out['gateways']), 'GBP without a USD or EUR rate: hidden');
    seed();
    set_params(['webhookSecret' => '']);
    $vars['currency'] = ['id' => 1, 'code' => 'USD'];
    eq(['banktransfer'], array_keys(harness_run_hook('ClientAreaPageCart', $vars)[0]['gateways']), 'incomplete settings: hidden');
    eq([[]], harness_run_hook('ClientAreaPageCart', ['gateways' => ['banktransfer' => ['sysname' => 'banktransfer']]]), 'not offered: untouched');
    eq([[]], harness_run_hook('ClientAreaPageCart', []), 'other cart pages: untouched');
});

// ======================================================================
// Logging
// ======================================================================

test('debug log: off writes nothing to the Module Log; on, it never contains the key or secret', function () {
    set_params(['debug' => '']);
    make_invoice(801, 1, 10);
    click_pay(801);
    eq([], $GLOBALS['whmcs_module_log'], 'nothing when off');
    set_params(['debug' => 'on']);
    make_invoice(802, 1, 10);
    click_pay(802);
    ok(count($GLOBALS['whmcs_module_log']) >= 1, 'requests are logged when on');
    eq('payvify', $GLOBALS['whmcs_module_log'][0]['module'], 'module name');
    eq([API_KEY, SECRET], $GLOBALS['whmcs_module_log'][0]['replace'], 'secrets passed to WHMCS for masking');
    contains('Create invoice', $GLOBALS['whmcs_module_log'][0]['action'], 'action');
    // The run.php after-test check proves neither secret is in the data.
    $row = latest_row(802);
    $raw = json_encode(webhook_body($row));
    send_webhook($raw, 'sha256=' . str_repeat('0', 64));
    contains('The signature does not match', json_encode($GLOBALS['whmcs_module_log']), 'refusals are explained in the debug log');
});
