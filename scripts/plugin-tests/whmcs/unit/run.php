<?php
// Unit harness for the Payvify WHMCS gateway module. Runs the real module code
// (modules/gateways/payvify.php, its lib/ classes and both hook files) against
// the WHMCS stubs in stubs.php and a fake Payvify API (fake-payvify.php on PHP's
// built-in server), so the real curl client is exercised too. Any PHP notice,
// warning or deprecation fails the run.
//
//   docker run --rm -v "<repo>/plugins/whmcs/package:/pkg:ro" \
//     -v "<repo>/scripts/plugin-tests/whmcs/unit:/harness:ro" php:8.3-cli php /harness/run.php [filter]
//
// Or simply: node scripts/plugin-tests/whmcs/run-unit.mjs

use Payvify\Whmcs\AdminUi;
use Payvify\Whmcs\Entry;
use Payvify\Whmcs\Payments;
use Payvify\Whmcs\Platform;
use Payvify\Whmcs\Security;
use Payvify\Whmcs\Settings;
use Payvify\Whmcs\Store;
use Payvify\Whmcs\Webhook;
use PayvifyTest\Db;
use PayvifyTest\Query;

error_reporting(E_ALL);
ini_set('display_errors', '1');

$GLOBALS['php_errors'] = [];
set_error_handler(static function (int $errno, string $errstr, string $errfile, int $errline): bool {
    if (!(error_reporting() & $errno)) {
        return false;
    }
    $GLOBALS['php_errors'][] = $errstr . ' in ' . $errfile . ':' . $errline;

    throw new ErrorException($errstr, 0, $errno, $errfile, $errline);
});

$pkg = rtrim(getenv('PAYVIFY_PKG') ?: '/pkg', '/');
$run = sys_get_temp_dir() . '/payvify-whmcs-' . getmypid();
$fake = $run . '/fake';
@mkdir($fake . '/invoices', 0777, true);

const API_KEY = 'pvf_live_0123456789abcdef0123456789abcdef0123456789abcdef';
const SUSPENDED_KEY = 'pvf_live_ffffffffffffffffffffffffffffffffffffffffffffffff';
const SECRET = 'whsec_00112233445566778899aabbccddeeff00112233445566ff';
const FAKE_PORT = 18405;
const FAKE_URL = 'http://127.0.0.1:18405';
const CLOSED_URL = 'http://127.0.0.1:18499';
const SYSTEM_URL = 'https://billing.example.com/';
const PAY_BASE = 'https://pay.example.test/pay/';

define('ROOTDIR', $pkg);
define('ADMINAREA', true);
session_id('harnesssession0001');
$_SESSION = [];

require __DIR__ . '/stubs.php';
require $pkg . '/modules/gateways/payvify.php';
require $pkg . '/includes/hooks/payvify_poll.php';
require $pkg . '/includes/hooks/payvify_pages.php';

// ----------------------------------------------------------------------
// Fake Payvify API
// ----------------------------------------------------------------------

$server = proc_open(
    [PHP_BINARY, '-S', '127.0.0.1:' . FAKE_PORT, __DIR__ . '/fake-payvify.php'],
    [1 => ['file', $run . '/server.log', 'a'], 2 => ['file', $run . '/server.log', 'a']],
    $pipes,
    null,
    ['PAYVIFY_FAKE_DIR' => $fake]
);
for ($i = 0; $i < 100; $i++) {
    $socket = @stream_socket_client('tcp://127.0.0.1:' . FAKE_PORT, $errno, $errstr, 0.2);
    if ($socket) {
        fclose($socket);
        break;
    }
    usleep(50000);
}
register_shutdown_function(static function () use ($server): void {
    if (is_resource($server)) {
        proc_terminate($server);
    }
});

function fake_reset(array $config = []): void
{
    global $fake;
    foreach (array_merge(glob($fake . '/invoices/*.json') ?: [], glob($fake . '/invoices/*.request') ?: []) as $file) {
        unlink($file);
    }
    @unlink($fake . '/requests.jsonl');
    file_put_contents($fake . '/config.json', json_encode($config + ['key' => API_KEY, 'suspended_key' => SUSPENDED_KEY, 'create_status' => 201, 'payment_url_base' => PAY_BASE]));
}

function fake_config(array $changes): void
{
    global $fake;
    $config = json_decode((string) file_get_contents($fake . '/config.json'), true);
    file_put_contents($fake . '/config.json', json_encode(array_merge($config, $changes)));
}

/** @return array<int, array> */
function fake_requests(): array
{
    global $fake;
    $file = $fake . '/requests.jsonl';
    if (!is_file($file)) {
        return [];
    }

    return array_values(array_map(static function (string $line): array {
        return json_decode($line, true);
    }, array_filter(explode("\n", (string) file_get_contents($file)))));
}

function fake_posts(): array
{
    return array_values(array_filter(fake_requests(), static function (array $r): bool {
        return $r['method'] === 'POST';
    }));
}

function fake_gets(): array
{
    return array_values(array_filter(fake_requests(), static function (array $r): bool {
        return $r['method'] === 'GET';
    }));
}

function fake_invoice(string $id): array
{
    global $fake;

    return json_decode((string) file_get_contents($fake . '/invoices/' . $id . '.json'), true);
}

function fake_set_invoice(string $id, array $changes, array $remove = []): void
{
    global $fake;
    $invoice = array_merge(fake_invoice($id), $changes);
    foreach ($remove as $key) {
        unset($invoice[$key]);
    }
    file_put_contents($fake . '/invoices/' . $id . '.json', json_encode($invoice));
}

function tx_hash(string $seed = 'ab'): string
{
    return '0x' . substr(str_repeat($seed, 32), 0, 64);
}

/** Marks a fake invoice paid the way Payvify reports it. */
function fake_pay(string $id, array $changes = []): void
{
    $invoice = fake_invoice($id);
    fake_set_invoice($id, array_merge([
        'status' => 'paid',
        'network' => 'base',
        'currency' => 'USDC',
        'pay_amount' => number_format((float) $invoice['requested_amount'], 2, '.', ''),
        'tx_hash' => tx_hash(),
        'confirmations' => 3,
        'paid_at' => gmdate('Y-m-d\TH:i:s.000\Z'),
    ], $changes));
}

// ----------------------------------------------------------------------
// WHMCS environment
// ----------------------------------------------------------------------

function base_params(array $changes = []): array
{
    return array_merge([
        'type' => 'Invoices',
        'name' => 'Pay with crypto',
        'paymentmethod' => 'payvify',
        'apiKey' => API_KEY,
        'webhookSecret' => SECRET,
        'apiBase' => FAKE_URL,
        'coins' => 'customer',
        'description' => '',
        'debug' => 'on',
        'systemurl' => SYSTEM_URL,
        'companyname' => 'Tom &amp; Jerry Hosting',
        'whmcsVersion' => '8.13.1-release.1',
        'convertto' => '',
    ], $changes);
}

function set_params(array $changes = []): array
{
    $GLOBALS['whmcs_gateway_params'] = base_params($changes);

    return $GLOBALS['whmcs_gateway_params'];
}

/** Currencies: USD default, EUR 0.92, GBP 0.79, JPY 150 (units per 1 USD). */
function seed(?array $currencies = null): void
{
    Db::reset([
        'tblcurrencies' => $currencies ?? [
            ['id' => 1, 'code' => 'USD', 'prefix' => '$', 'suffix' => ' USD', 'rate' => '1.00000', 'default' => 1],
            ['id' => 2, 'code' => 'EUR', 'prefix' => '', 'suffix' => ' EUR', 'rate' => '0.92000', 'default' => 0],
            ['id' => 3, 'code' => 'GBP', 'prefix' => '', 'suffix' => ' GBP', 'rate' => '0.79000', 'default' => 0],
            ['id' => 4, 'code' => 'JPY', 'prefix' => '', 'suffix' => ' JPY', 'rate' => '150.00000', 'default' => 0],
        ],
        'tblclients' => [
            ['id' => 1, 'currency' => 1],
            ['id' => 2, 'currency' => 2],
            ['id' => 3, 'currency' => 3],
            ['id' => 4, 'currency' => 4],
            ['id' => 5, 'currency' => 0],
        ],
        'tblinvoices' => [],
        'tblaccounts' => [],
        'tblconfiguration' => [
            ['setting' => 'SystemURL', 'value' => SYSTEM_URL],
            ['setting' => 'CompanyName', 'value' => 'Tom & Jerry Hosting'],
        ],
    ]);
}

function make_invoice(int $id, int $userId, float $total, string $status = 'Unpaid', array $extra = []): void
{
    \WHMCS\Database\Capsule::table('tblinvoices')->insert(array_merge([
        'id' => $id,
        'userid' => $userId,
        'invoicenum' => '',
        'status' => $status,
        'total' => number_format($total, 2, '.', ''),
        'paymentmethod' => 'payvify',
        'datepaid' => null,
    ], $extra));
}

function add_transaction(int $invoiceId, float $amount, string $transId = 'manual-1'): void
{
    \WHMCS\Database\Capsule::table('tblaccounts')->insert([
        'invoiceid' => $invoiceId,
        'transid' => $transId,
        'amountin' => $amount,
        'amountout' => 0,
        'fees' => 0,
        'gateway' => 'banktransfer',
        'date' => gmdate('Y-m-d H:i:s'),
    ]);
}

function invoice_status(int $id): string
{
    foreach (Db::rows('tblinvoices') as $row) {
        if ((int) $row['id'] === $id) {
            return (string) $row['status'];
        }
    }

    return '';
}

function platform(): Platform
{
    $params = $GLOBALS['whmcs_gateway_params'];

    return new Platform($params, Settings::fromParams($params));
}

function payments(): Payments
{
    return new Payments(platform());
}

/** The Pay now click, with a valid token. */
function click_pay(int $invoiceId, ?int $now = null): array
{
    return Entry::decidePay(platform(), 'POST', ['invoiceid' => (string) $invoiceId, 'token' => Security::linkToken('pay', $invoiceId, SECRET)], [], $now ?? time());
}

/** @return array[] Store rows of an invoice, newest first */
function rows_for(int $invoiceId): array
{
    return Store::forInvoice($invoiceId, 50);
}

function latest_row(int $invoiceId): array
{
    $rows = rows_for($invoiceId);
    ok(count($rows) > 0, 'a Payvify invoice row exists for invoice ' . $invoiceId);

    return $rows[0];
}

function webhook_body(array $row, array $changes = []): array
{
    return array_merge([
        'event' => 'invoice.paid',
        'invoice_id' => $row['payvify_invoice_id'],
        'order_id' => (string) $row['whmcs_invoice_id'],
        'merchant_id' => 'mrc_test',
        'status' => 'paid',
        'base_amount' => (float) $row['amount'],
        'amount_currency' => $row['amount_currency'],
        'requested_amount' => (float) $row['amount'],
        'pay_amount' => number_format((float) $row['amount'], 2, '.', ''),
        'merchant_amount' => '0.00',
        'fee_amount' => '0.00',
        'fee_percent' => 0.5,
        'currency' => 'USDC',
        'network' => 'base',
        'settlement_mode' => 'router_split',
        'merchant_wallet' => '0xmerchant',
        'payer_wallet' => '0xpayer',
        'tx_hash' => tx_hash(),
        'confirmations' => 3,
        'metadata' => [],
        'paid_at' => gmdate('Y-m-d\TH:i:s.000\Z'),
        'timestamp' => gmdate('Y-m-d\TH:i:s.000\Z'),
    ], $changes);
}

/** @return array{status: int, body: array} */
function send_webhook(string $raw, ?string $signature, string $method = 'POST', ?int $now = null): array
{
    return Webhook::handle($method, $raw, $signature, platform(), $now ?? time());
}

function signed_webhook(array $body, string $secret = SECRET): array
{
    $raw = json_encode($body);

    return send_webhook($raw, Security::sign($raw, $secret));
}

function activity_text(): string
{
    return implode("\n", array_map(static function (array $e): string {
        return $e['message'];
    }, $GLOBALS['whmcs_activity_log']));
}

function gateway_statuses(): array
{
    return array_map(static function (array $e): string {
        return $e['status'];
    }, $GLOBALS['whmcs_gateway_log']);
}

// ----------------------------------------------------------------------
// Tiny test runner
// ----------------------------------------------------------------------

$tests = [];

function test(string $name, callable $fn): void
{
    $GLOBALS['tests'][] = [$name, $fn];
}

function ok($condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException('Assertion failed: ' . $message);
    }
}

function eq($expected, $actual, string $message): void
{
    if ($expected !== $actual) {
        throw new RuntimeException('Assertion failed: ' . $message . "\n    expected: " . var_export($expected, true) . "\n    actual:   " . var_export($actual, true));
    }
}

function contains(string $needle, string $haystack, string $message): void
{
    if (strpos($haystack, $needle) === false) {
        throw new RuntimeException('Assertion failed: ' . $message . "\n    looking for: " . $needle . "\n    in: " . substr($haystack, 0, 1500));
    }
}

function throws(callable $fn, string $class, string $message): Throwable
{
    try {
        $fn();
    } catch (Throwable $e) {
        ok($e instanceof $class, $message . ' (got ' . get_class($e) . ': ' . $e->getMessage() . ')');

        return $e;
    }
    throw new RuntimeException('Assertion failed: ' . $message . ' (nothing was thrown)');
}

require __DIR__ . '/tests.php';

$filter = $argv[1] ?? '';
$failed = 0;
$passed = 0;
foreach ($tests as [$name, $fn]) {
    if ($filter !== '' && stripos($name, $filter) === false) {
        continue;
    }
    $GLOBALS['php_errors'] = [];
    $GLOBALS['whmcs_gateway_log'] = [];
    $GLOBALS['whmcs_activity_log'] = [];
    $GLOBALS['whmcs_module_log'] = [];
    $GLOBALS['whmcs_payments'] = [];
    $GLOBALS['whmcs_add_payment_fails'] = false;
    $GLOBALS['whmcs_config'] = ['SystemURL' => SYSTEM_URL, 'CompanyName' => 'Tom & Jerry Hosting'];
    $_SESSION = [];
    $_GET = [];
    Query::$log = [];
    Store::resetCache();
    AdminUi::resetCache();
    set_params();
    seed();
    fake_reset();

    try {
        $fn();
        if ($GLOBALS['php_errors']) {
            throw new RuntimeException('PHP diagnostics: ' . implode('; ', $GLOBALS['php_errors']));
        }
        // No secret may reach a WHMCS log (the masking list passed to logModuleCall aside)...
        $logs = json_encode([
            $GLOBALS['whmcs_gateway_log'],
            $GLOBALS['whmcs_activity_log'],
            array_map(static function (array $e): array {
                unset($e['replace']);

                return $e;
            }, $GLOBALS['whmcs_module_log']),
        ]);
        ok(strpos($logs, API_KEY) === false && strpos($logs, SECRET) === false, 'the logs contain no API key or webhook secret');
        // ...and the webhook secret never leaves the server; the key only in its header.
        foreach (fake_requests() as $request) {
            ok(strpos((string) $request['raw'], SECRET) === false && strpos((string) $request['raw'], API_KEY) === false, 'no secret in a request body');
            ok($request['method'] === 'POST' || $request['key'] === null, 'GET requests carry no API key');
        }
        $passed++;
        echo "  ok   {$name}\n";
    } catch (Throwable $e) {
        $failed++;
        echo "  FAIL {$name}\n       " . str_replace("\n", "\n       ", $e->getMessage()) . "\n       at " . $e->getFile() . ':' . $e->getLine() . "\n";
    }
}

echo "\nPHP " . PHP_VERSION . ": {$passed} passed, {$failed} failed\n";
exit($failed ? 1 : 0);
