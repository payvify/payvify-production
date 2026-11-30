<?php
/**
 * Payvify for OpenCart 1.0.0: admin model.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT
 * @link      https://payvify.io/integrations/opencart
 */
namespace Opencart\Admin\Model\Extension\Payvify\Payment;

if (!defined('DIR_OPENCART')) {
	exit;
}

class Payvify extends \Opencart\System\Engine\Model {
	/**
	 * One row per Payvify invoice. An order can have several (an expired
	 * invoice, then a new one), so a late payment of an older invoice is still
	 * recognised and checked.
	 */
	public function install(): void {
		$this->db->query("CREATE TABLE IF NOT EXISTS `" . DB_PREFIX . "payvify_order` (
			`payvify_order_id` int(11) NOT NULL AUTO_INCREMENT,
			`order_id` int(11) NOT NULL,
			`store_id` int(11) NOT NULL DEFAULT '0',
			`invoice_id` varchar(64) NOT NULL,
			`payment_url` varchar(512) NOT NULL DEFAULT '',
			`return_key` varchar(64) NOT NULL DEFAULT '',
			`amount` decimal(15,2) NOT NULL DEFAULT '0.00',
			`amount_currency` varchar(3) NOT NULL DEFAULT 'USD',
			`order_amount` decimal(15,4) NOT NULL DEFAULT '0.0000',
			`order_currency` varchar(3) NOT NULL DEFAULT '',
			`rate` decimal(24,12) NOT NULL DEFAULT '1.000000000000',
			`network` varchar(16) NOT NULL DEFAULT '',
			`currency` varchar(10) NOT NULL DEFAULT '',
			`status` varchar(16) NOT NULL DEFAULT 'pending',
			`tx_hash` varchar(128) NOT NULL DEFAULT '',
			`paid_network` varchar(16) NOT NULL DEFAULT '',
			`paid_currency` varchar(10) NOT NULL DEFAULT '',
			`pay_amount` varchar(40) NOT NULL DEFAULT '',
			`paid_at` int(11) NOT NULL DEFAULT '0',
			`expires_at` int(11) NOT NULL DEFAULT '0',
			`created_at` int(11) NOT NULL DEFAULT '0',
			`updated_at` int(11) NOT NULL DEFAULT '0',
			`checked_at` int(11) NOT NULL DEFAULT '0',
			PRIMARY KEY (`payvify_order_id`),
			UNIQUE KEY `invoice_id` (`invoice_id`),
			KEY `order_id` (`order_id`),
			KEY `status_created` (`status`, `created_at`)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci");
	}

	/**
	 * Uninstalling keeps the table: it is the record of which invoice paid which
	 * order, and a reinstall picks the open invoices up again.
	 */
	public function uninstall(): void {
	}

	/** @return array<int, array<string, mixed>> */
	public function getRows(int $order_id): array {
		$query = $this->db->query("SELECT * FROM `" . DB_PREFIX . "payvify_order` WHERE `order_id` = '" . (int)$order_id . "' ORDER BY `payvify_order_id` DESC LIMIT 20");

		return $query->rows;
	}

	public function tableExists(): bool {
		$query = $this->db->query("SHOW TABLES LIKE '" . $this->db->escape(DB_PREFIX . 'payvify_order') . "'");

		return (bool)$query->num_rows;
	}
}
