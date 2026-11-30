<?php
// Unit harness for the Payvify OpenCart extension. Runs the real library,
// model and controller code against the stubs in stubs.php and a fake Payvify
// API (fake-payvify.php on PHP's built-in server). Any PHP notice, warning or
// deprecation fails the run, because OpenCart turns them into a redirect.
//
//   docker run --rm -v "<repo>/plugins/opencart/package:/ext:ro" -v "<repo>/scripts/plugin-tests/opencart/unit:/harness:ro" php:8.3-cli php /harness/run.php
use Opencart\System\Engine\Registry;
use Opencart\System\Library\Extension\Payvify\Gateway;
use PayvifyTest\Cache;
use PayvifyTest\Cart;
use PayvifyTest\CartModel;
use PayvifyTest\Config;
use PayvifyTest\CronModel;
use PayvifyTest\Currency;
use PayvifyTest\CurrencyModel;
use PayvifyTest\Db;
use PayvifyTest\Document;
use PayvifyTest\GeoZoneModel;
use PayvifyTest\Language;
use PayvifyTest\Loader;
use PayvifyTest\Log;
use PayvifyTest\OrderModel;
use PayvifyTest\Redirect;
use PayvifyTest\Request;
use PayvifyTest\Response;
use PayvifyTest\Schema;
use PayvifyTest\Session;
use PayvifyTest\SettingModel;
use PayvifyTest\StatusModel;
use PayvifyTest\Url;
use PayvifyTest\User;

error_reporting(E_ALL);

$GLOBALS['php_errors'] = [];

set_error_handler(static function (int $errno, string $errstr, string $errfile, int $errline): bool {
	if (!(error_reporting() & $errno)) {
		return false; // @-suppressed in the harness itself
	}

	$GLOBALS['php_errors'][] = $errstr . ' in ' . $errfile . ':' . $errline;

	throw new ErrorException($errstr, 0, $errno, $errfile, $errline);
});

$ext = rtrim(getenv('PAYVIFY_EXT') ?: '/ext', '/');
$run = sys_get_temp_dir() . '/payvify-oc-' . getmypid();
$fake = $run . '/fake';

@mkdir($run . '/logs', 0777, true);
@mkdir($fake . '/invoices', 0777, true);

define('DIR_OPENCART', $run . '/');
define('DIR_LOGS', $run . '/logs/');
define('DB_PREFIX', 'oc_');
define('DB_DATABASE', 'payvify_test');
define('VERSION', '4.0.2.3');
define('HTTP_CATALOG', 'https://shop.test/');

require __DIR__ . '/stubs.php';
require $ext . '/system/library/gateway.php';
require $ext . '/catalog/model/payment/payvify.php';
require $ext . '/catalog/controller/payment/payvify.php';
require $ext . '/admin/model/payment/payvify.php';
require $ext . '/admin/controller/payment/payvify.php';

const API_KEY = 'pvf_live_0123456789abcdef0123456789abcdef0123456789abcdef';
const SUSPENDED_KEY = 'pvf_live_ffffffffffffffffffffffffffffffffffffffffffffffff';
const SECRET = 'whsec_00112233445566778899aabbccddeeff00112233445566ff';
const CRON_TOKEN = '0123456789abcdef0123456789abcdef';
const FAKE_PORT = 8099;
const FAKE_URL = 'http://127.0.0.1:8099';

// ----------------------------------------------------------------------
// Fake Payvify API
// ----------------------------------------------------------------------

$server = proc_open([PHP_BINARY, '-S', '127.0.0.1:' . FAKE_PORT, __DIR__ . '/fake-payvify.php'], [1 => ['file', $run . '/server.log', 'a'], 2 => ['file', $run . '/server.log', 'a']], $pipes, null, ['PAYVIFY_FAKE_DIR' => $fake]);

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

function fake_reset(array $config = []): void {
	global $fake;

	foreach (array_merge(glob($fake . '/invoices/*.json') ?: [], glob($fake . '/invoices/*.request') ?: []) as $file) {
		unlink($file);
	}

	@unlink($fake . '/requests.jsonl');

	file_put_contents($fake . '/config.json', json_encode($config + ['key' => API_KEY, 'suspended_key' => SUSPENDED_KEY, 'create_status' => 201]));
}

/** @return array<int, array<string, mixed>> */
function fake_requests(): array {
	global $fake;

	$file = $fake . '/requests.jsonl';

	if (!is_file($file)) {
		return [];
	}

	return array_map(static fn (string $line): array => json_decode($line, true), array_filter(explode("\n", (string)file_get_contents($file))));
}

function fake_invoice(string $id): array {
	global $fake;

	return json_decode((string)file_get_contents($fake . '/invoices/' . $id . '.json'), true);
}

function fake_set_invoice(string $id, array $changes, array $remove = []): void {
	global $fake;

	$invoice = array_merge(fake_invoice($id), $changes);

	foreach ($remove as $key) {
		unset($invoice[$key]);
	}

	file_put_contents($fake . '/invoices/' . $id . '.json', json_encode($invoice));
}

/** Changes the fake API's settings, keeping the others (for example create_answer). */
function fake_config(array $changes): void {
	global $fake;

	$config = json_decode((string)file_get_contents($fake . '/config.json'), true);

	file_put_contents($fake . '/config.json', json_encode(array_merge(is_array($config) ? $config : [], $changes)));
}

/** @return string[] the invoices the fake API has made */
function fake_invoice_files(): array {
	global $fake;

	return glob($fake . '/invoices/*.json') ?: [];
}

// ----------------------------------------------------------------------
// Test environment
// ----------------------------------------------------------------------

final class Env {
	public Registry $registry;
	public Config $config;
	public Request $request;
	public Response $response;
	public Session $session;
	public Db $db;
	public Loader $load;
	public Cache $cache;
	public Currency $currency;
	public Cart $cart;
	public OrderModel $orders;
	public CartModel $cartModel;
	public SettingModel $settings;
	public CronModel $cron;
	public CurrencyModel $currencyModel;
	public User $user;
	public Log $log;
	public Language $language;
	public Document $document;

	public function __construct(string $application, string $ext) {
		$this->registry = new Registry();
		$this->config = new Config();
		$this->request = new Request();
		$this->response = new Response();
		$this->session = new Session();
		$this->db = new Db();
		$this->cache = new Cache();
		$this->currency = new Currency();
		$this->cart = new Cart();
		$this->orders = new OrderModel($this->db);
		$this->cartModel = new CartModel();
		$this->settings = new SettingModel();
		$this->cron = new CronModel();
		$this->currencyModel = new CurrencyModel();
		$this->user = new User();
		$this->log = new Log();
		$this->language = new Language($ext . '/' . $application);
		$this->document = new Document();
		$this->load = new Loader($this->registry, $application);

		Schema::create($this->db);
		$this->db->pdo->exec(Schema::PAYVIFY_ORDER);

		foreach (['config' => $this->config, 'request' => $this->request, 'response' => $this->response, 'session' => $this->session, 'db' => $this->db, 'load' => $this->load, 'cache' => $this->cache, 'currency' => $this->currency, 'cart' => $this->cart, 'user' => $this->user, 'log' => $this->log, 'language' => $this->language, 'document' => $this->document, 'url' => new Url()] as $key => $value) {
			$this->registry->set($key, $value);
		}

		$this->load->provide('checkout/order', $this->orders);
		$this->load->provide('checkout/cart', $this->cartModel);
		$this->load->provide('setting/setting', $this->settings);
		$this->load->provide('setting/cron', $this->cron);
		$this->load->provide('localisation/order_status', new StatusModel());
		$this->load->provide('localisation/geo_zone', new GeoZoneModel());
		$this->load->provide('localisation/currency', $this->currencyModel);

		$this->currency->currencies = [
			'USD' => ['value' => 1.0, 'decimal_place' => 2],
			'EUR' => ['value' => 0.92, 'decimal_place' => 2],
			'GBP' => ['value' => 0.79, 'decimal_place' => 2],
			'JPY' => ['value' => 150.0, 'decimal_place' => 0]
		];

		$this->config->data = [
			'payment_payvify_status'          => '1',
			'payment_payvify_title'           => 'Pay with crypto',
			'payment_payvify_description'     => '',
			'payment_payvify_api_key'         => API_KEY,
			'payment_payvify_webhook_secret'  => SECRET,
			'payment_payvify_url'             => FAKE_URL,
			'payment_payvify_rail'            => '',
			'payment_payvify_order_status_id' => '1',
			'payment_payvify_paid_status_id'  => '2',
			'payment_payvify_geo_zone_id'     => '0',
			'payment_payvify_sort_order'      => '3',
			'payment_payvify_debug'           => '1',
			'payment_payvify_cron_token'      => CRON_TOKEN,
			'config_order_status_id'          => '1',
			'config_processing_status'        => ['5', '1', '2', '12', '3'],
			'config_complete_status'          => ['5', '3'],
			'config_currency'                 => 'USD',
			'config_language'                 => 'en-gb',
			'config_url'                      => 'https://shop.test/',
			'config_error_filename'           => 'error.log',
			'config_checkout_payment_address' => '1'
		];
	}

	public function addOrder(int $order_id, float $total, string $currency = 'USD', float $currency_value = 1.0, int $status = 0, string $code = Gateway::PAYMENT_CODE): void {
		$statement = $this->db->pdo->prepare('INSERT INTO `oc_order` (`order_id`, `order_status_id`, `store_name`, `store_url`, `total`, `currency_code`, `currency_value`, `payment_method`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
		$statement->execute([$order_id, $status, 'Tom &amp; Jerry\'s Shop', 'https://shop.test/', number_format($total, 4, '.', ''), $currency, number_format($currency_value, 8, '.', ''), json_encode(['name' => 'Pay with crypto', 'code' => $code])]);

		$this->session->data['order_id'] = $order_id;
		$this->session->data['payment_method'] = ['name' => 'Pay with crypto', 'code' => $code];
		$this->session->data['currency'] = $currency;

		$this->orders->products[$order_id] = [['product_id' => '40', 'quantity' => '1']];
		$this->cart->products = [['product_id' => 40, 'quantity' => 1]];
		$this->cartModel->total = $total;
	}

	public function order(int $order_id): array {
		return $this->db->one('SELECT * FROM `oc_order` WHERE `order_id` = ' . $order_id);
	}

	public function history(int $order_id): array {
		return $this->db->all('SELECT * FROM `oc_order_history` WHERE `order_id` = ' . $order_id . ' ORDER BY `order_history_id`');
	}

	public function invoices(int $order_id): array {
		return $this->db->all('SELECT * FROM `oc_payvify_order` WHERE `order_id` = ' . $order_id . ' ORDER BY `payvify_order_id`');
	}

	public function catalog(): CatalogController {
		$this->response->headers = [];
		$this->response->output = '';

		return new CatalogController($this->registry);
	}

	public function admin(): \Opencart\Admin\Controller\Extension\Payvify\Payment\Payvify {
		$this->response->headers = [];
		$this->response->output = '';

		return new \Opencart\Admin\Controller\Extension\Payvify\Payment\Payvify($this->registry);
	}

	public function json(): array {
		$data = json_decode($this->response->output, true);

		return is_array($data) ? $data : [];
	}
}

/** The real controller with the two input/output seams pointed at the test. */
final class CatalogController extends \Opencart\Catalog\Controller\Extension\Payvify\Payment\Payvify {
	public string $raw = '';
	public int $status = 200;

	protected function rawBody(): string {
		return $this->raw;
	}

	protected function sendStatus(int $status): void {
		$this->status = $status;
	}
}

function catalog_env(): Env {
	global $ext;

	return new Env('catalog', $ext);
}

function admin_env(): Env {
	global $ext;

	$env = new Env('admin', $ext);
	$env->session->data['user_token'] = 'tok';
	$env->config->data = ['config_order_status_id' => '1', 'config_processing_status' => ['5', '1', '2', '12', '3']];

	return $env;
}

/** Places the order with Payvify and returns the new invoice row. */
function place_order(Env $env, int $order_id, float $total, string $currency = 'USD', float $currency_value = 1.0): array {
	$env->addOrder($order_id, $total, $currency, $currency_value);

	$env->catalog()->confirm();

	$json = $env->json();

	ok(isset($json['redirect']), 'confirm returns a redirect: ' . json_encode($json));

	$rows = $env->invoices($order_id);

	return end($rows);
}

function webhook_body(array $row, array $changes = []): array {
	return array_merge([
		'event'            => 'invoice.paid',
		'invoice_id'       => $row['invoice_id'],
		'order_id'         => (string)$row['order_id'],
		'merchant_id'      => 'mrc_test',
		'status'           => 'paid',
		'base_amount'      => (float)$row['amount'],
		'amount_currency'  => $row['amount_currency'],
		'requested_amount' => (float)$row['amount'],
		'pay_amount'       => '12.34',
		'merchant_amount'  => '12.28',
		'fee_amount'       => '0.06',
		'fee_percent'      => 0.5,
		'currency'         => 'USDC',
		'network'          => 'base',
		'settlement_mode'  => 'router_split',
		'merchant_wallet'  => '0xmerchant',
		'payer_wallet'     => '0xpayer',
		'tx_hash'          => '0x' . str_repeat('ab', 32),
		'confirmations'    => 3,
		'metadata'         => [],
		'paid_at'          => gmdate('Y-m-d\TH:i:s.000\Z'),
		'timestamp'        => gmdate('Y-m-d\TH:i:s.000\Z')
	], $changes);
}

/** Sends a webhook; returns [http status, decoded body]. */
function send_webhook(Env $env, string $raw, ?string $signature, string $method = 'POST'): array {
	$controller = $env->catalog();
	$controller->raw = $raw;

	$env->request->server['REQUEST_METHOD'] = $method;

	if ($signature === null) {
		unset($env->request->server['HTTP_X_PAYVIFY_SIGNATURE']);
	} else {
		$env->request->server['HTTP_X_PAYVIFY_SIGNATURE'] = $signature;
	}

	$controller->callback();

	foreach ($env->response->headers as $header) {
		ok(stripos($header, 'Location:') !== 0, 'the webhook never redirects');
	}

	return [$controller->status, $env->json()];
}

function signed_webhook(Env $env, array $body, string $secret = SECRET): array {
	$raw = json_encode($body);

	return send_webhook($env, $raw, Gateway::sign($raw, $secret));
}

// ----------------------------------------------------------------------
// Tiny test runner
// ----------------------------------------------------------------------

$tests = [];

function test(string $name, callable $fn): void {
	$GLOBALS['tests'][] = [$name, $fn];
}

function ok(mixed $condition, string $message): void {
	if (!$condition) {
		throw new RuntimeException('Assertion failed: ' . $message);
	}
}

function eq(mixed $expected, mixed $actual, string $message): void {
	if ($expected !== $actual) {
		throw new RuntimeException('Assertion failed: ' . $message . "\n    expected: " . var_export($expected, true) . "\n    actual:   " . var_export($actual, true));
	}
}

function last_note(Env $env, int $order_id): string {
	$history = $env->history($order_id);
	$last = end($history);

	return $last ? (string)$last['comment'] : '';
}

function logs(): string {
	$text = '';

	foreach (glob(DIR_LOGS . '*') ?: [] as $file) {
		$text .= (string)file_get_contents($file);
	}

	return $text;
}

require __DIR__ . '/tests.php';

$failed = 0;
$passed = 0;

foreach ($tests as [$name, $fn]) {
	$GLOBALS['php_errors'] = [];

	foreach (glob(DIR_LOGS . '*') ?: [] as $file) {
		unlink($file);
	}

	fake_reset();

	try {
		$fn();

		if ($GLOBALS['php_errors']) {
			throw new RuntimeException('PHP diagnostics: ' . implode('; ', $GLOBALS['php_errors']));
		}

		// No secret may ever reach a log file.
		$log = logs();
		ok(strpos($log, API_KEY) === false && strpos($log, SECRET) === false, 'the logs contain no API key or webhook secret');

		$passed++;
		echo "  ok   {$name}\n";
	} catch (Throwable $e) {
		$failed++;
		echo "  FAIL {$name}\n       " . str_replace("\n", "\n       ", $e->getMessage()) . "\n       at " . $e->getFile() . ':' . $e->getLine() . "\n";
	}
}

echo "\nPHP " . PHP_VERSION . ": {$passed} passed, {$failed} failed\n";

exit($failed ? 1 : 0);
