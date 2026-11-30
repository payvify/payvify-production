<?php
/**
 * Payvify for OpenCart 1.0.0: admin controller.
 *
 * Settings page (Extensions > Extensions > Payments > Payvify Crypto Payments),
 * Test connection, the Payvify log, install/uninstall and the Payvify tab on
 * the order page. Every route needs a logged-in admin with the user token
 * (OpenCart checks both); changes also need the "modify" permission.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT
 * @link      https://payvify.io/integrations/opencart
 */
namespace Opencart\Admin\Controller\Extension\Payvify\Payment;

use Opencart\System\Library\Extension\Payvify\Gateway;

if (!defined('DIR_OPENCART')) {
	exit;
}

if (!class_exists('\Opencart\System\Library\Extension\Payvify\Gateway')) {
	require_once(__DIR__ . '/../../../system/library/gateway.php');
}

class Payvify extends \Opencart\System\Engine\Controller {
	private const ROUTE = 'extension/payvify/payment/payvify';
	private const LOG_FILE = 'payvify.log';

	public function index(): void {
		$this->load->language(self::ROUTE);

		$this->document->setTitle($this->language->get('heading_title'));

		$token = 'user_token=' . $this->session->data['user_token'];

		$data['breadcrumbs'] = [];

		$data['breadcrumbs'][] = [
			'text' => $this->language->get('text_home'),
			'href' => $this->url->link('common/dashboard', $token)
		];

		$data['breadcrumbs'][] = [
			'text' => $this->language->get('text_extension'),
			'href' => $this->url->link('marketplace/extension', $token . '&type=payment')
		];

		$data['breadcrumbs'][] = [
			'text' => $this->language->get('heading_title'),
			'href' => $this->url->link(self::ROUTE, $token)
		];

		$data['save'] = $this->url->link(self::ROUTE . '.save', $token);
		$data['test'] = $this->url->link(self::ROUTE . '.test', $token);
		$data['clear_log'] = $this->url->link(self::ROUTE . '.clearlog', $token);
		$data['back'] = $this->url->link('marketplace/extension', $token . '&type=payment');

		$this->load->model('setting/setting');

		$settings = $this->model_setting_setting->getSetting('payment_payvify');

		$value = static function (string $key, string $default = '') use ($settings): string {
			$stored = $settings['payment_payvify_' . $key] ?? null;

			return is_scalar($stored) ? (string)$stored : $default;
		};

		$escape = static function (string $text): string {
			return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
		};

		// Text settings are stored HTML-escaped by OpenCart and printed as they are, like the core extensions do.
		$data['payment_payvify_status'] = $value('status') === '1';
		$data['payment_payvify_title'] = $value('title', Gateway::DEFAULT_TITLE);
		$data['payment_payvify_description'] = $value('description', Gateway::DEFAULT_DESCRIPTION);
		$data['payment_payvify_url'] = $escape($value('url', Gateway::DEFAULT_URL));
		$data['payment_payvify_rail'] = $value('rail');
		$data['payment_payvify_order_status_id'] = (int)$value('order_status_id', (string)$this->config->get('config_order_status_id'));
		$data['payment_payvify_paid_status_id'] = (int)$value('paid_status_id', '2');
		$data['payment_payvify_geo_zone_id'] = (int)$value('geo_zone_id', '0');
		$data['payment_payvify_sort_order'] = $escape($value('sort_order', '0'));
		$data['payment_payvify_debug'] = $value('debug') === '1';

		// Secrets are never printed: only whether one is saved and its last characters.
		foreach (['api_key', 'webhook_secret'] as $key) {
			$saved = $value($key);
			$valid = Gateway::isValidCredential($key, $saved);

			$data[$key . '_saved'] = $valid;
			$data[$key . '_hint'] = $valid ? sprintf($this->language->get('text_saved_secret'), $escape(Gateway::secretHint($saved))) : $this->language->get('text_not_saved');
		}

		$data['rails'] = [['value' => '', 'text' => $this->language->get('text_customer_choice')]];

		foreach (Gateway::RAILS as $rail => $label) {
			$data['rails'][] = ['value' => $rail, 'text' => $label];
		}

		$this->load->model('localisation/order_status');

		$data['order_statuses'] = $this->model_localisation_order_status->getOrderStatuses();

		$this->load->model('localisation/geo_zone');

		$data['geo_zones'] = $this->model_localisation_geo_zone->getGeoZones();

		$catalog = defined('HTTP_CATALOG') ? rtrim((string)HTTP_CATALOG, '/') . '/' : '';
		$cron_token = $value('cron_token');

		$data['webhook_url'] = $escape($catalog . 'index.php?route=extension/payvify/payment/payvify.callback');
		$data['cron_url'] = Gateway::isValidToken($cron_token) ? $escape($catalog . 'index.php?route=extension/payvify/payment/payvify.cron&token=' . $cron_token) : '';
		$data['help_opencart_cron'] = sprintf($this->language->get('help_opencart_cron'), '<code>' . $escape($catalog . 'index.php?route=cron/cron') . '</code>');
		$data['cron_status'] = $this->cronStatus();
		$data['notices'] = $this->notices($value('status') === '1', $catalog);
		$data['log'] = $this->logTail();

		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');

		$this->response->setOutput($this->load->view(self::ROUTE, $data));
	}

	public function save(): void {
		$this->load->language(self::ROUTE);

		$json = [];

		if (!$this->user->hasPermission('modify', self::ROUTE)) {
			$json['error']['warning'] = $this->language->get('error_permission');
		} elseif (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST') {
			$json['error']['warning'] = $this->language->get('error_method');
		}

		if (!$json) {
			$this->load->model('setting/setting');

			$saved = $this->model_setting_setting->getSetting('payment_payvify');
			$result = Gateway::validateSettings($this->request->post, $saved, $this->orderStatusIds(), $this->geoZoneIds(), (int)$this->config->get('config_order_status_id'));

			if ($result['errors']) {
				$json['error']['warning'] = $this->language->get('error_warning');

				foreach ($result['errors'] as $field => $code) {
					$json['error'][$field] = $this->language->get('error_' . $code);
				}
			} else {
				$this->model_setting_setting->editSetting('payment_payvify', $result['values']);

				$json['success'] = $this->language->get('text_success');
			}
		}

		$this->response->addHeader('Content-Type: application/json');
		$this->response->setOutput(json_encode($json));
	}

	/**
	 * Posts {} with the API key typed in the form (or the saved one). Payvify
	 * answers 400 for a valid key, 401 for a wrong one and 403 for a suspended
	 * account.
	 */
	public function test(): void {
		$this->load->language(self::ROUTE);

		$json = [];

		if (!$this->user->hasPermission('modify', self::ROUTE)) {
			$json['error'] = $this->language->get('error_permission');
		} elseif (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST') {
			$json['error'] = $this->language->get('error_method');
		}

		if (!$json) {
			$this->load->model('setting/setting');

			$saved = $this->model_setting_setting->getSetting('payment_payvify');

			$typed_key = $this->request->post['payment_payvify_api_key'] ?? '';
			$typed_key = is_string($typed_key) ? (string)preg_replace('/\s+/', '', html_entity_decode($typed_key, ENT_QUOTES, 'UTF-8')) : '';
			$key = $typed_key !== '' ? $typed_key : (is_string($saved['payment_payvify_api_key'] ?? null) ? $saved['payment_payvify_api_key'] : '');

			$typed_url = $this->request->post['payment_payvify_url'] ?? '';
			$typed_url = is_string($typed_url) ? trim(html_entity_decode($typed_url, ENT_QUOTES, 'UTF-8')) : '';
			$url = $typed_url !== '' ? $typed_url : (is_string($saved['payment_payvify_url'] ?? null) ? $saved['payment_payvify_url'] : Gateway::DEFAULT_URL);
			$base = Gateway::normalizeBaseUrl($url);

			if (!Gateway::isValidApiKey($key)) {
				$json['error'] = $key === '' ? $this->language->get('error_api_key_required') : $this->language->get('error_api_key');
			} elseif ($base === '') {
				$json['error'] = $this->language->get('error_url');
			} else {
				$response = Gateway::http('POST', $base . '/api/v1/invoices', Gateway::requestHeaders($key), '{}', 15);
				$result = Gateway::connectionResult($response['status']);

				if ($result === 'valid') {
					$json['success'] = $this->language->get('text_test_valid');
				} elseif ($result === 'invalid_key') {
					$json['error'] = $this->language->get('error_test_invalid_key');
				} elseif ($result === 'suspended') {
					$json['error'] = $this->language->get('error_test_suspended');
				} else {
					$detail = $response['status'] > 0 ? 'HTTP ' . $response['status'] : 'no answer';

					$json['error'] = sprintf($this->language->get('error_test_unreachable'), htmlspecialchars($detail, ENT_QUOTES, 'UTF-8'));
				}
			}
		}

		$this->response->addHeader('Content-Type: application/json');
		$this->response->setOutput(json_encode($json));
	}

	public function clearlog(): void {
		$this->load->language(self::ROUTE);

		$json = [];

		if (!$this->user->hasPermission('modify', self::ROUTE)) {
			$json['error'] = $this->language->get('error_permission');
		} elseif (($this->request->server['REQUEST_METHOD'] ?? '') !== 'POST') {
			$json['error'] = $this->language->get('error_method');
		}

		if (!$json) {
			$file = DIR_LOGS . self::LOG_FILE;

			if (is_file($file) && is_writable($file)) {
				file_put_contents($file, '');
			}

			$json['success'] = $this->language->get('text_log_cleared');
		}

		$this->response->addHeader('Content-Type: application/json');
		$this->response->setOutput(json_encode($json));
	}

	/**
	 * Called by Extensions > Payments > Install: creates the table, saves the
	 * defaults (keeping any setting already present) and registers the hourly check.
	 */
	public function install(): void {
		if (!$this->user->hasPermission('modify', 'extension/payment')) {
			return;
		}

		$this->load->model('extension/payvify/payment/payvify');

		$this->model_extension_payvify_payment_payvify->install();

		$this->load->model('setting/setting');

		$current = $this->model_setting_setting->getSetting('payment_payvify');

		$status_ids = $this->orderStatusIds();
		$pending = (int)$this->config->get('config_order_status_id');
		$paid = in_array(2, $status_ids, true) && $pending !== 2 ? 2 : 0;

		if (!$paid) {
			foreach ((array)$this->config->get('config_processing_status') as $status_id) {
				if ((int)$status_id > 0 && (int)$status_id !== $pending) {
					$paid = (int)$status_id;

					break;
				}
			}
		}

		$defaults = [
			'payment_payvify_status'          => '0',
			'payment_payvify_title'           => Gateway::DEFAULT_TITLE,
			'payment_payvify_description'     => htmlspecialchars(Gateway::DEFAULT_DESCRIPTION, ENT_COMPAT, 'UTF-8'),
			'payment_payvify_api_key'         => '',
			'payment_payvify_webhook_secret'  => '',
			'payment_payvify_url'             => Gateway::DEFAULT_URL,
			'payment_payvify_rail'            => '',
			'payment_payvify_order_status_id' => (string)($pending > 0 ? $pending : 1),
			'payment_payvify_paid_status_id'  => (string)($paid > 0 ? $paid : 2),
			'payment_payvify_geo_zone_id'     => '0',
			'payment_payvify_sort_order'      => '0',
			'payment_payvify_debug'           => '0',
			'payment_payvify_cron_token'      => Gateway::newToken()
		];

		$this->model_setting_setting->editSetting('payment_payvify', array_merge($defaults, $current));

		$this->load->model('setting/cron');

		$this->model_setting_cron->deleteCronByCode('payvify');
		$this->model_setting_cron->addCron('payvify', 'Payvify: checks unpaid crypto orders, in case a payment notification was blocked.', 'hour', self::ROUTE . '.cron', true);
	}

	/**
	 * Called by Extensions > Payments > Uninstall. OpenCart deletes the settings;
	 * the invoice table is kept (see the admin model).
	 */
	public function uninstall(): void {
		if (!$this->user->hasPermission('modify', 'extension/payment')) {
			return;
		}

		$this->load->model('setting/cron');

		$this->model_setting_cron->deleteCronByCode('payvify');
	}

	/**
	 * The Payvify tab on Sales > Orders > (order). Returns HTML.
	 */
	public function order(): string {
		if (!$this->user->hasPermission('access', self::ROUTE)) {
			return '';
		}

		$this->load->language(self::ROUTE);
		$this->load->model('extension/payvify/payment/payvify');

		$order_id = (int)($this->request->get['order_id'] ?? 0);

		$escape = static function (string $text): string {
			return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
		};

		$date = static function (int $time): string {
			return $time > 0 ? date('Y-m-d H:i', $time) : '';
		};

		$rows = $this->model_extension_payvify_payment_payvify->tableExists() ? $this->model_extension_payvify_payment_payvify->getRows($order_id) : [];

		$data['invoices'] = [];
		$checkable = false;

		foreach ($rows as $row) {
			$status = (string)$row['status'];
			$label = $this->language->get('text_status_' . $status);
			$tx = Gateway::cleanTxHash($row['tx_hash']);
			$network = Gateway::cleanNetwork($row['paid_network'] !== '' ? $row['paid_network'] : $row['network']);
			$amount = Gateway::formatMoney((float)$row['amount']) . ' ' . (string)$row['amount_currency'];

			if ((string)$row['order_currency'] !== (string)$row['amount_currency'] && (float)$row['rate'] > 0) {
				$amount .= ' (' . sprintf($this->language->get('text_converted'), Gateway::formatMoney((float)$row['order_amount']), (string)$row['order_currency'], (string)$row['order_currency'], Gateway::formatRate((float)$row['rate'])) . ')';
			}

			$payment = '';

			if ($row['pay_amount'] !== '' || $row['paid_currency'] !== '') {
				$payment = trim((string)$row['pay_amount'] . ' ' . (string)$row['paid_currency'] . ($network !== '' ? ' on ' . Gateway::NETWORK_NAMES[$network] : ''));
			}

			if (in_array($status, [Gateway::STATUS_PENDING, Gateway::STATUS_CONFIRMING, Gateway::STATUS_EXPIRED, Gateway::STATUS_REPLACED], true)) {
				$checkable = true;
			}

			$data['invoices'][] = [
				'invoice_id'  => $escape((string)$row['invoice_id']),
				'payment_url' => Gateway::isSafeRedirectUrl((string)$row['payment_url']) ? $escape((string)$row['payment_url']) : '',
				'status'      => $escape($label !== 'text_status_' . $status ? $label : $status),
				'review'      => in_array($status, [Gateway::STATUS_REVIEW, Gateway::STATUS_UNVERIFIED], true),
				'paid'        => $status === Gateway::STATUS_PAID,
				'amount'      => $escape($amount),
				'payment'     => $escape($payment),
				'tx_hash'     => $escape($tx),
				'tx_url'      => $escape(Gateway::explorerUrl($network, $tx)),
				'created'     => $escape($date((int)$row['created_at'])),
				'expires'     => $escape($date((int)$row['expires_at']))
			];
		}

		$this->load->model('setting/setting');

		$cron_token = (string)$this->model_setting_setting->getValue('payment_payvify_cron_token');
		$catalog = defined('HTTP_CATALOG') ? rtrim((string)HTTP_CATALOG, '/') . '/' : '';

		$data['check_url'] = $checkable && Gateway::isValidToken($cron_token) ? $escape($catalog . 'index.php?route=extension/payvify/payment/payvify.cron&token=' . $cron_token . '&order_id=' . $order_id) : '';

		return $this->load->view(self::ROUTE . '_order', $data);
	}

	/** @return int[] */
	private function orderStatusIds(): array {
		$this->load->model('localisation/order_status');

		$ids = [];

		foreach ($this->model_localisation_order_status->getOrderStatuses() as $status) {
			$ids[] = (int)$status['order_status_id'];
		}

		return $ids;
	}

	/** @return int[] */
	private function geoZoneIds(): array {
		$this->load->model('localisation/geo_zone');

		$ids = [];

		foreach ($this->model_localisation_geo_zone->getGeoZones() as $geo_zone) {
			$ids[] = (int)$geo_zone['geo_zone_id'];
		}

		return $ids;
	}

	/**
	 * Warnings shown above the form.
	 *
	 * @return array<int, array{type: string, text: string}>
	 */
	private function notices(bool $enabled, string $catalog): array {
		$this->load->model('setting/setting');

		$settings = $this->model_setting_setting->getSetting('payment_payvify');
		$notices = [];

		$key = is_string($settings['payment_payvify_api_key'] ?? null) ? $settings['payment_payvify_api_key'] : '';
		$secret = is_string($settings['payment_payvify_webhook_secret'] ?? null) ? $settings['payment_payvify_webhook_secret'] : '';

		if (!Gateway::isValidApiKey($key) || !Gateway::isValidWebhookSecret($secret)) {
			$notices[] = ['type' => $enabled ? 'danger' : 'info', 'text' => $this->language->get('text_notice_not_configured')];
		}

		$this->load->model('localisation/currency');

		$currencies = $this->model_localisation_currency->getCurrencies();
		$usd = isset($currencies['USD']) && (float)$currencies['USD']['value'] > 0;
		$hidden = [];
		$converted = [];

		foreach ($currencies as $code => $currency) {
			if (!is_string($code) || $code === 'USD' || $code === 'EUR' || empty($currency['status'])) {
				continue;
			}

			if ($usd && (float)$currency['value'] > 0) {
				$converted[] = $code;
			} else {
				$hidden[] = $code;
			}
		}

		if ($hidden) {
			$notices[] = ['type' => 'warning', 'text' => sprintf($this->language->get('text_notice_currency'), htmlspecialchars(implode(', ', $hidden), ENT_QUOTES, 'UTF-8'))];
		}

		if ($converted) {
			$notices[] = ['type' => 'info', 'text' => sprintf($this->language->get('text_notice_converted'), htmlspecialchars(implode(', ', $converted), ENT_QUOTES, 'UTF-8'))];
		}

		if (strncasecmp($catalog, 'http://', 7) === 0) {
			$notices[] = ['type' => 'warning', 'text' => $this->language->get('text_notice_https')];
		}

		return $notices;
	}

	private function cronStatus(): string {
		$this->load->model('setting/cron');

		$cron = $this->model_setting_cron->getCronByCode('payvify');

		if (!$cron) {
			return $this->language->get('text_cron_missing');
		}

		$added = strtotime((string)$cron['date_added']);
		$modified = strtotime((string)$cron['date_modified']);

		if ($modified === false || $added === false || $modified <= $added) {
			return $this->language->get('text_cron_never');
		}

		return sprintf($this->language->get('text_cron_last'), htmlspecialchars(date('Y-m-d H:i', $modified), ENT_QUOTES, 'UTF-8'));
	}

	/** The last 60 lines of the Payvify log, escaped. */
	private function logTail(): string {
		$file = DIR_LOGS . self::LOG_FILE;

		if (!is_file($file) || !is_readable($file)) {
			return '';
		}

		$size = filesize($file);

		if (!$size) {
			return '';
		}

		$handle = fopen($file, 'rb');

		if ($handle === false) {
			return '';
		}

		fseek($handle, max(0, $size - 16384));

		$text = (string)stream_get_contents($handle);

		fclose($handle);

		$lines = array_slice(preg_split('/\r?\n/', trim($text)) ?: [], -60);

		return htmlspecialchars(implode("\n", $lines), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
	}
}
