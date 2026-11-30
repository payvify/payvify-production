<?php
// Small stand-ins for the OpenCart 4 classes the Payvify extension touches, so
// the real controller and model code can run without OpenCart. Storage is an
// in-memory SQLite database with the columns the extension and the fake order
// model use.
namespace Opencart\System\Engine {
	class Registry {
		private array $data = [];

		public function get(string $key): mixed {
			return $this->data[$key] ?? null;
		}

		public function set(string $key, mixed $value): void {
			$this->data[$key] = $value;
		}

		public function has(string $key): bool {
			return isset($this->data[$key]);
		}
	}

	abstract class Base {
		protected Registry $registry;

		public function __construct(Registry $registry) {
			$this->registry = $registry;
		}

		public function __get(string $key): mixed {
			if (!$this->registry->has($key)) {
				throw new \RuntimeException('Stub registry has no "' . $key . '"');
			}

			return $this->registry->get($key);
		}

		public function __set(string $key, mixed $value): void {
			$this->registry->set($key, $value);
		}
	}

	abstract class Controller extends Base {
	}

	abstract class Model extends Base {
	}

	/** Like OpenCart's Proxy: each public method is a closure property. */
	class Proxy {
		private array $methods = [];

		public function __construct(object $target) {
			foreach (get_class_methods($target) as $method) {
				if (substr($method, 0, 2) !== '__') {
					$this->methods[$method] = function (mixed &...$args) use ($target, $method): mixed {
						return $target->$method(...$args);
					};
				}
			}
		}

		public function &__get(string $key): mixed {
			if (!isset($this->methods[$key])) {
				throw new \RuntimeException('Proxy has no method ' . $key);
			}

			return $this->methods[$key];
		}

		public function __call(string $method, array $args): mixed {
			foreach ($args as $key => &$value);

			if (!isset($this->methods[$method])) {
				throw new \RuntimeException('Proxy has no method ' . $method);
			}

			return call_user_func_array($this->methods[$method], $args);
		}
	}
}

namespace PayvifyTest {
	use Opencart\System\Engine\Proxy;
	use Opencart\System\Engine\Registry;

	final class Redirect extends \RuntimeException {
		public string $url;

		public function __construct(string $url) {
			parent::__construct('redirect ' . $url);
			$this->url = $url;
		}
	}

	final class Config {
		public array $data = [];

		public function get(string $key): mixed {
			return $this->data[$key] ?? null;
		}

		public function set(string $key, mixed $value): void {
			$this->data[$key] = $value;
		}

		public function has(string $key): bool {
			return isset($this->data[$key]);
		}
	}

	final class Request {
		public array $get = [];
		public array $post = [];
		public array $server = ['REQUEST_METHOD' => 'GET', 'HTTPS' => false];
		public array $cookie = [];
		public array $files = [];
	}

	final class Response {
		public array $headers = [];
		public string $output = '';

		public function addHeader(string $header): void {
			$this->headers[] = $header;
		}

		public function setOutput(string $output): void {
			$this->output = $output;
		}

		public function redirect(string $url, int $status = 302): void {
			throw new Redirect(str_replace('&amp;', '&', $url));
		}
	}

	final class Session {
		public array $data = [];
	}

	final class Document {
		public string $title = '';

		public function setTitle(string $title): void {
			$this->title = $title;
		}
	}

	final class User {
		public bool $allowed = true;

		public function hasPermission(string $type, string $route): bool {
			return $this->allowed;
		}
	}

	final class Url {
		public function link(string $route, string|array $args = '', bool $js = false): string {
			$url = 'http://shop.test/index.php?route=' . $route . ($args ? '&' . (is_array($args) ? http_build_query($args) : trim($args, '&')) : '');

			return $js ? $url : str_replace('&', '&amp;', $url);
		}
	}

	final class Cache {
		public array $data = [];

		public function get(string $key): mixed {
			return $this->data[$key] ?? null;
		}

		public function set(string $key, mixed $value, int $expire = 0): void {
			$this->data[$key] = $value;
		}

		public function delete(string $key): void {
			unset($this->data[$key]);
		}
	}

	final class Log {
		public array $lines = [];

		public function write(string|array $message): void {
			$this->lines[] = is_string($message) ? $message : print_r($message, true);
		}
	}

	final class Language {
		public array $data = [];
		private string $dir;

		public function __construct(string $dir) {
			$this->dir = $dir;
		}

		public function get(string $key): string {
			return isset($this->data[$key]) ? (string)$this->data[$key] : $key;
		}

		public function all(): array {
			return $this->data;
		}

		public function load(string $route, string $prefix = ''): array {
			if ($route === 'extension/payvify/payment/payvify') {
				$_ = [];

				require($this->dir . '/language/en-gb/payment/payvify.php');

				foreach ($_ as $key => $value) {
					$this->data[($prefix !== '' ? $prefix . '_' : '') . $key] = $value;
				}
			}

			return $this->data;
		}
	}

	final class Currency {
		/** @var array<string, array{value: float, decimal_place: int}> */
		public array $currencies = [];

		public function has(string $code): bool {
			return isset($this->currencies[$code]);
		}

		public function getValue(string $code): float {
			return $this->currencies[$code]['value'] ?? 0.0;
		}

		public function getDecimalPlace(string $code): int {
			return $this->currencies[$code]['decimal_place'] ?? 0;
		}
	}

	final class Cart {
		public bool $subscription = false;
		public array $products = [];

		public function hasSubscription(): bool {
			return $this->subscription;
		}

		public function getTaxes(): array {
			return [];
		}

		public function getProducts(): array {
			return $this->products;
		}
	}

	/** OpenCart's DB interface over SQLite, with the two MySQL-only statements the extension uses translated. */
	final class Db {
		public \PDO $pdo;
		public array $queries = [];
		private int $affected = 0;

		public function __construct() {
			$this->pdo = new \PDO('sqlite::memory:');
			$this->pdo->setAttribute(\PDO::ATTR_ERRMODE, \PDO::ERRMODE_EXCEPTION);
			$this->pdo->setAttribute(\PDO::ATTR_STRINGIFY_FETCHES, true);
		}

		public function query(string $sql): object {
			$this->queries[] = $sql;

			if (preg_match("/^SHOW TABLES LIKE '([^']+)'/", $sql, $match)) {
				$sql = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '" . $match[1] . "'";
			}

			if (preg_match('/^CREATE TABLE IF NOT EXISTS `oc_payvify_order`/', $sql)) {
				$sql = Schema::PAYVIFY_ORDER;
			}

			if (preg_match('/GET_LOCK|RELEASE_LOCK/', $sql)) {
				throw new \Exception('Error: no such function in SQLite');
			}

			$statement = $this->pdo->query($sql);
			$this->affected = $statement->rowCount();
			$rows = $statement->columnCount() > 0 ? $statement->fetchAll(\PDO::FETCH_ASSOC) : [];

			return (object)['row' => $rows[0] ?? [], 'rows' => $rows, 'num_rows' => count($rows)];
		}

		public function escape(string $value): string {
			return str_replace("'", "''", $value);
		}

		public function countAffected(): int {
			return $this->affected;
		}

		public function getLastId(): int {
			return (int)$this->pdo->lastInsertId();
		}

		public function all(string $sql): array {
			return $this->pdo->query($sql)->fetchAll(\PDO::FETCH_ASSOC);
		}

		public function one(string $sql): array {
			return $this->all($sql)[0] ?? [];
		}
	}

	final class Schema {
		public const PAYVIFY_ORDER = 'CREATE TABLE IF NOT EXISTS `oc_payvify_order` (
			`payvify_order_id` INTEGER PRIMARY KEY AUTOINCREMENT,
			`order_id` INTEGER NOT NULL,
			`store_id` INTEGER NOT NULL DEFAULT 0,
			`invoice_id` TEXT NOT NULL UNIQUE,
			`payment_url` TEXT NOT NULL DEFAULT \'\',
			`return_key` TEXT NOT NULL DEFAULT \'\',
			`amount` TEXT NOT NULL DEFAULT \'0.00\',
			`amount_currency` TEXT NOT NULL DEFAULT \'USD\',
			`order_amount` TEXT NOT NULL DEFAULT \'0.0000\',
			`order_currency` TEXT NOT NULL DEFAULT \'\',
			`rate` TEXT NOT NULL DEFAULT \'1.000000000000\',
			`network` TEXT NOT NULL DEFAULT \'\',
			`currency` TEXT NOT NULL DEFAULT \'\',
			`status` TEXT NOT NULL DEFAULT \'pending\',
			`tx_hash` TEXT NOT NULL DEFAULT \'\',
			`paid_network` TEXT NOT NULL DEFAULT \'\',
			`paid_currency` TEXT NOT NULL DEFAULT \'\',
			`pay_amount` TEXT NOT NULL DEFAULT \'\',
			`paid_at` INTEGER NOT NULL DEFAULT 0,
			`expires_at` INTEGER NOT NULL DEFAULT 0,
			`created_at` INTEGER NOT NULL DEFAULT 0,
			`updated_at` INTEGER NOT NULL DEFAULT 0,
			`checked_at` INTEGER NOT NULL DEFAULT 0
		)';

		public static function create(Db $db): void {
			$db->pdo->exec('CREATE TABLE `oc_order` (`order_id` INTEGER PRIMARY KEY, `order_status_id` INTEGER NOT NULL DEFAULT 0, `store_id` INTEGER NOT NULL DEFAULT 0, `store_name` TEXT NOT NULL DEFAULT \'\', `store_url` TEXT NOT NULL DEFAULT \'\', `total` TEXT NOT NULL, `currency_code` TEXT NOT NULL, `currency_value` TEXT NOT NULL, `payment_method` TEXT NOT NULL DEFAULT \'\', `transaction_id` TEXT NOT NULL DEFAULT \'\', `language_id` INTEGER NOT NULL DEFAULT 1)');
			$db->pdo->exec('CREATE TABLE `oc_order_history` (`order_history_id` INTEGER PRIMARY KEY AUTOINCREMENT, `order_id` INTEGER NOT NULL, `order_status_id` INTEGER NOT NULL, `notify` INTEGER NOT NULL, `comment` TEXT NOT NULL)');
			$db->pdo->exec('CREATE TABLE `oc_zone_to_geo_zone` (`zone_to_geo_zone_id` INTEGER PRIMARY KEY AUTOINCREMENT, `country_id` INTEGER, `zone_id` INTEGER, `geo_zone_id` INTEGER)');
		}
	}

	/** checkout/order: the four methods the extension calls, on the SQLite tables above. */
	final class OrderModel {
		public array $products = [];
		public bool $failHistory = false;
		private Db $db;

		public const STATUS_NAMES = [1 => 'Pending', 2 => 'Processing', 5 => 'Complete', 7 => 'Canceled', 11 => 'Refunded', 17 => 'Awaiting crypto'];

		public function __construct(Db $db) {
			$this->db = $db;
		}

		public function getOrder(int $order_id): array {
			$row = $this->db->one('SELECT * FROM `oc_order` WHERE `order_id` = ' . (int)$order_id);

			if (!$row) {
				return [];
			}

			$row['payment_method'] = json_decode((string)$row['payment_method'], true);
			$row['order_status'] = self::STATUS_NAMES[(int)$row['order_status_id']] ?? '';

			return $row;
		}

		public function addHistory(int $order_id, int $order_status_id, string $comment = '', bool $notify = false, bool $override = false): void {
			if ($this->failHistory) {
				throw new \Exception('Error: lost connection to the database');
			}

			$this->db->pdo->exec('UPDATE `oc_order` SET `order_status_id` = ' . (int)$order_status_id . ' WHERE `order_id` = ' . (int)$order_id);

			$statement = $this->db->pdo->prepare('INSERT INTO `oc_order_history` (`order_id`, `order_status_id`, `notify`, `comment`) VALUES (?, ?, ?, ?)');
			$statement->execute([$order_id, $order_status_id, (int)$notify, $comment]);
		}

		public function editTransactionId(int $order_id, string $transaction_id): void {
			$statement = $this->db->pdo->prepare('UPDATE `oc_order` SET `transaction_id` = ? WHERE `order_id` = ?');
			$statement->execute([$transaction_id, $order_id]);
		}

		public function getProducts(int $order_id): array {
			return $this->products[$order_id] ?? [];
		}
	}

	final class CartModel {
		public float $total = 0.0;

		public function getTotals(array &$totals, array &$taxes, float|int &$total): void {
			$total = $this->total;
		}
	}

	final class SettingModel {
		public array $settings = [];

		public function getSetting(string $code, int $store_id = 0): array {
			$out = [];

			foreach ($this->settings as $key => $value) {
				if (str_starts_with($key, $code . '_')) {
					$out[$key] = $value;
				}
			}

			return $out;
		}

		public function editSetting(string $code, array $data, int $store_id = 0): void {
			foreach (array_keys($this->settings) as $key) {
				if (str_starts_with($key, $code . '_')) {
					unset($this->settings[$key]);
				}
			}

			foreach ($data as $key => $value) {
				if (str_starts_with($key, $code)) {
					$this->settings[$key] = $value;
				}
			}
		}

		public function getValue(string $key, int $store_id = 0): string {
			return (string)($this->settings[$key] ?? '');
		}
	}

	final class CronModel {
		public array $crons = [];

		public function addCron(string $code, string $description, string $cycle, string $action, bool $status): int {
			$this->crons[$code] = ['code' => $code, 'description' => $description, 'cycle' => $cycle, 'action' => $action, 'status' => (int)$status, 'date_added' => '2026-11-30 10:00:00', 'date_modified' => '2026-11-30 10:00:00'];

			return count($this->crons);
		}

		public function deleteCronByCode(string $code): void {
			unset($this->crons[$code]);
		}

		public function getCronByCode(string $code): array {
			return $this->crons[$code] ?? [];
		}
	}

	final class StatusModel {
		public function getOrderStatuses(array $data = []): array {
			$out = [];

			foreach (OrderModel::STATUS_NAMES as $id => $name) {
				$out[] = ['order_status_id' => (string)$id, 'name' => $name];
			}

			return $out;
		}
	}

	final class GeoZoneModel {
		public function getGeoZones(array $data = []): array {
			return [['geo_zone_id' => '3', 'name' => 'UK VAT Zone'], ['geo_zone_id' => '4', 'name' => 'UK Shipping']];
		}
	}

	final class CurrencyModel {
		public array $currencies = [];

		public function getCurrencies(array $data = []): array {
			return $this->currencies;
		}
	}

	final class Loader {
		public array $views = [];
		private Registry $registry;
		private string $application;
		private array $models = [];

		public function __construct(Registry $registry, string $application) {
			$this->registry = $registry;
			$this->application = $application;
		}

		public function model(string $route): void {
			$key = 'model_' . str_replace('/', '_', $route);

			if ($this->registry->has($key)) {
				return;
			}

			if ($route === 'extension/payvify/payment/payvify') {
				$class = $this->application === 'admin' ? '\Opencart\Admin\Model\Extension\Payvify\Payment\Payvify' : '\Opencart\Catalog\Model\Extension\Payvify\Payment\Payvify';
				$object = new $class($this->registry);
			} elseif (isset($this->models[$route])) {
				$object = $this->models[$route];
			} else {
				throw new \RuntimeException('Stub loader has no model ' . $route);
			}

			$this->registry->set($key, new Proxy($object));
		}

		/** Registers the fake core models. */
		public function provide(string $route, object $object): void {
			$this->models[$route] = $object;
		}

		public function language(string $route, string $prefix = ''): array {
			return $this->registry->get('language')->load($route, $prefix);
		}

		public function view(string $route, array $data = []): string {
			$data = array_merge($this->registry->get('language')->all(), $data);
			$this->views[] = ['route' => $route, 'data' => $data];

			return 'VIEW ' . $route . ' ' . json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
		}

		public function controller(string $route, mixed ...$args): mixed {
			return '';
		}
	}
}
