<?php
/**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 * @link      https://payvify.io/integrations/prestashop
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

/**
 * The module's own tables.
 *
 * ps_payvify_order: one row per Payvify invoice (an order can have several
 * over time: a new one is created when the customer retries after the
 * previous one expired). Dates are stored in UTC.
 *
 * ps_payvify_note: what the module recorded on an order (payment confirmed,
 * invoice expired, payments that need a review), shown on the order page.
 *
 * All values are escaped here; callers pass plain PHP values.
 */
class PayvifyOrderStore
{
    const STATUS_PENDING = 'pending';
    const STATUS_CONFIRMING = 'confirming';
    const STATUS_PAID = 'paid';
    const STATUS_EXPIRED = 'expired';
    /** Payvify reported a payment the module did not apply: the merchant has to look at it. */
    const STATUS_REVIEW = 'review';

    /** @var array<string, int> named locks this request holds, with their nesting depth */
    private $held = array();

    /**
     * @return string[]
     */
    public static function schema()
    {
        $engine = defined('_MYSQL_ENGINE_') ? _MYSQL_ENGINE_ : 'InnoDB';

        return array(
            'CREATE TABLE IF NOT EXISTS `' . _DB_PREFIX_ . 'payvify_order` (
                `id_payvify_order` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                `id_order` INT UNSIGNED NOT NULL DEFAULT 0,
                `id_cart` INT UNSIGNED NOT NULL DEFAULT 0,
                `id_shop` INT UNSIGNED NOT NULL DEFAULT 0,
                `order_reference` VARCHAR(64) NOT NULL DEFAULT \'\',
                `invoice_id` VARCHAR(64) NOT NULL,
                `payment_url` VARCHAR(500) NOT NULL DEFAULT \'\',
                `expires_at` DATETIME NULL DEFAULT NULL,
                `amount` DECIMAL(20,2) NOT NULL DEFAULT 0,
                `amount_currency` VARCHAR(3) NOT NULL DEFAULT \'USD\',
                `order_currency` VARCHAR(3) NOT NULL DEFAULT \'\',
                `order_total` DECIMAL(20,6) NOT NULL DEFAULT 0,
                `rate` DECIMAL(24,12) NOT NULL DEFAULT 1,
                `status` VARCHAR(16) NOT NULL DEFAULT \'pending\',
                `network` VARCHAR(32) NOT NULL DEFAULT \'\',
                `pay_currency` VARCHAR(16) NOT NULL DEFAULT \'\',
                `pay_amount` VARCHAR(64) NOT NULL DEFAULT \'\',
                `tx_hash` VARCHAR(160) NOT NULL DEFAULT \'\',
                `checked_at` DATETIME NULL DEFAULT NULL,
                `created_at` DATETIME NOT NULL,
                `updated_at` DATETIME NOT NULL,
                PRIMARY KEY (`id_payvify_order`),
                UNIQUE KEY `payvify_invoice_id` (`invoice_id`),
                KEY `payvify_id_order` (`id_order`),
                KEY `payvify_status_created` (`status`, `created_at`)
            ) ENGINE=' . $engine . ' DEFAULT CHARSET=utf8mb4',
            'CREATE TABLE IF NOT EXISTS `' . _DB_PREFIX_ . 'payvify_note` (
                `id_payvify_note` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                `id_order` INT UNSIGNED NOT NULL,
                `invoice_id` VARCHAR(64) NOT NULL DEFAULT \'\',
                `kind` VARCHAR(16) NOT NULL DEFAULT \'info\',
                `message` TEXT NOT NULL,
                `created_at` DATETIME NOT NULL,
                PRIMARY KEY (`id_payvify_note`),
                KEY `payvify_note_order` (`id_order`)
            ) ENGINE=' . $engine . ' DEFAULT CHARSET=utf8mb4',
        );
    }

    /**
     * @return bool
     */
    public function install()
    {
        foreach (self::schema() as $sql) {
            if (!Db::getInstance()->execute($sql)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param array $row id_order, id_cart, id_shop, order_reference, invoice_id, payment_url,
     *                   expires_at (UTC "Y-m-d H:i:s" or null), amount, amount_currency,
     *                   order_currency, order_total, rate, status
     *
     * @return bool
     */
    public function insertInvoice(array $row)
    {
        $now = self::now();
        $expires = !empty($row['expires_at']) ? '\'' . pSQL($row['expires_at']) . '\'' : 'NULL';
        $sql = 'INSERT INTO `' . _DB_PREFIX_ . 'payvify_order`
            (`id_order`, `id_cart`, `id_shop`, `order_reference`, `invoice_id`, `payment_url`, `expires_at`,
             `amount`, `amount_currency`, `order_currency`, `order_total`, `rate`, `status`, `created_at`, `updated_at`)
            VALUES ('
            . (int) $row['id_order'] . ', '
            . (int) $row['id_cart'] . ', '
            . (int) $row['id_shop'] . ', '
            . '\'' . pSQL(substr((string) $row['order_reference'], 0, 64)) . '\', '
            . '\'' . pSQL(substr((string) $row['invoice_id'], 0, 64)) . '\', '
            . '\'' . pSQL(substr((string) $row['payment_url'], 0, 500)) . '\', '
            . $expires . ', '
            . self::decimal($row['amount'], 2) . ', '
            . '\'' . pSQL(substr((string) $row['amount_currency'], 0, 3)) . '\', '
            . '\'' . pSQL(substr((string) $row['order_currency'], 0, 3)) . '\', '
            . self::decimal($row['order_total'], 6) . ', '
            . self::decimal($row['rate'], 12) . ', '
            . '\'' . pSQL(isset($row['status']) ? $row['status'] : self::STATUS_PENDING) . '\', '
            . '\'' . $now . '\', \'' . $now . '\')';

        return (bool) Db::getInstance()->execute($sql);
    }

    /**
     * @param string $invoiceId
     *
     * @return array|null
     */
    public function findByInvoiceId($invoiceId)
    {
        $row = Db::getInstance()->getRow(
            'SELECT * FROM `' . _DB_PREFIX_ . 'payvify_order` WHERE `invoice_id` = \'' . pSQL((string) $invoiceId) . '\'',
            false
        );

        return is_array($row) ? $row : null;
    }

    /**
     * @param int $idOrder
     *
     * @return array|null the most recent invoice of the order
     */
    public function latestForOrder($idOrder)
    {
        $row = Db::getInstance()->getRow(
            'SELECT * FROM `' . _DB_PREFIX_ . 'payvify_order` WHERE `id_order` = ' . (int) $idOrder
            . ' ORDER BY `id_payvify_order` DESC',
            false
        );

        return is_array($row) ? $row : null;
    }

    /**
     * @param int $idOrder
     *
     * @return array[] newest first
     */
    public function listForOrder($idOrder)
    {
        $rows = Db::getInstance()->executeS(
            'SELECT * FROM `' . _DB_PREFIX_ . 'payvify_order` WHERE `id_order` = ' . (int) $idOrder
            . ' ORDER BY `id_payvify_order` DESC LIMIT 50',
            true,
            false
        );

        return is_array($rows) ? $rows : array();
    }

    /**
     * @param int $idOrder
     * @param string $exceptInvoiceId
     *
     * @return bool another invoice of this order was already applied as paid
     */
    public function hasOtherPaidInvoice($idOrder, $exceptInvoiceId)
    {
        return (bool) Db::getInstance()->getValue(
            'SELECT `id_payvify_order` FROM `' . _DB_PREFIX_ . 'payvify_order` WHERE `id_order` = ' . (int) $idOrder
            . ' AND `status` = \'' . self::STATUS_PAID . '\' AND `invoice_id` <> \'' . pSQL((string) $exceptInvoiceId) . '\'',
            false
        );
    }

    /**
     * @param string $invoiceId
     * @param array $fields column => value (status, network, pay_currency, pay_amount, tx_hash, expires_at, checked_at)
     *
     * @return bool
     */
    public function update($invoiceId, array $fields)
    {
        $set = array();
        foreach ($fields as $column => $value) {
            if (!in_array($column, array('status', 'network', 'pay_currency', 'pay_amount', 'tx_hash', 'expires_at', 'checked_at', 'payment_url'), true)) {
                continue;
            }
            if ($value === null) {
                $set[] = '`' . $column . '` = NULL';
            } else {
                $set[] = '`' . $column . '` = \'' . pSQL(substr((string) $value, 0, $column === 'payment_url' ? 500 : 160)) . '\'';
            }
        }
        if (!$set) {
            return true;
        }
        $set[] = '`updated_at` = \'' . self::now() . '\'';

        return (bool) Db::getInstance()->execute(
            'UPDATE `' . _DB_PREFIX_ . 'payvify_order` SET ' . implode(', ', $set)
            . ' WHERE `invoice_id` = \'' . pSQL((string) $invoiceId) . '\''
        );
    }

    /**
     * Like update(), but never touches an invoice that is already paid or in
     * review: a late or out-of-order report cannot undo a final status.
     *
     * @param string $invoiceId
     * @param array $fields
     *
     * @return bool
     */
    public function updateOpen($invoiceId, array $fields)
    {
        $set = array();
        foreach ($fields as $column => $value) {
            if (!in_array($column, array('status', 'network', 'pay_currency', 'pay_amount', 'tx_hash', 'expires_at'), true) || $value === null) {
                continue;
            }
            $set[] = '`' . $column . '` = \'' . pSQL(substr((string) $value, 0, 160)) . '\'';
        }
        if (!$set) {
            return true;
        }
        $set[] = '`updated_at` = \'' . self::now() . '\'';

        return (bool) Db::getInstance()->execute(
            'UPDATE `' . _DB_PREFIX_ . 'payvify_order` SET ' . implode(', ', $set)
            . ' WHERE `invoice_id` = \'' . pSQL((string) $invoiceId) . '\''
            . ' AND `status` NOT IN (\'' . self::STATUS_PAID . '\', \'' . self::STATUS_REVIEW . '\')'
        );
    }

    /**
     * Atomically moves an invoice to a final status (paid or review). Only one
     * caller can win, even when the webhook and a status check arrive together.
     *
     * @param string $invoiceId
     * @param string $status STATUS_PAID or STATUS_REVIEW
     * @param array $fields network, pay_currency, pay_amount, tx_hash
     *
     * @return bool true when this call made the change
     */
    public function claimFinal($invoiceId, $status, array $fields)
    {
        $status = $status === self::STATUS_REVIEW ? self::STATUS_REVIEW : self::STATUS_PAID;
        $set = array('`status` = \'' . $status . '\'', '`updated_at` = \'' . self::now() . '\'');
        foreach (array('network', 'pay_currency', 'pay_amount', 'tx_hash') as $column) {
            if (isset($fields[$column]) && $fields[$column] !== '') {
                $set[] = '`' . $column . '` = \'' . pSQL(substr((string) $fields[$column], 0, 160)) . '\'';
            }
        }
        $db = Db::getInstance();
        $ok = $db->execute(
            'UPDATE `' . _DB_PREFIX_ . 'payvify_order` SET ' . implode(', ', $set)
            . ' WHERE `invoice_id` = \'' . pSQL((string) $invoiceId) . '\''
            . ' AND `status` NOT IN (\'' . self::STATUS_PAID . '\', \'' . self::STATUS_REVIEW . '\')'
        );

        return $ok && (int) $db->Affected_Rows() === 1;
    }

    /**
     * Invoices worth asking Payvify about: created in the last 48 hours, not
     * final, and whose order still waits for a Payvify payment. Expired
     * invoices are included because Payvify can still settle a payment sent
     * just before the deadline. Least recently checked first.
     *
     * @param int $limit
     * @param string $createdAfter UTC "Y-m-d H:i:s"
     * @param int $awaitingStateId
     *
     * @return array[]
     */
    public function listForPolling($limit, $createdAfter, $awaitingStateId)
    {
        $rows = Db::getInstance()->executeS(
            'SELECT p.* FROM `' . _DB_PREFIX_ . 'payvify_order` p
             INNER JOIN `' . _DB_PREFIX_ . 'orders` o ON o.`id_order` = p.`id_order`
             WHERE p.`status` IN (\'' . self::STATUS_PENDING . '\', \'' . self::STATUS_CONFIRMING . '\', \'' . self::STATUS_EXPIRED . '\')
               AND p.`created_at` >= \'' . pSQL((string) $createdAfter) . '\'
               AND o.`current_state` = ' . (int) $awaitingStateId . '
             ORDER BY (p.`checked_at` IS NULL) DESC, p.`checked_at` ASC, p.`id_payvify_order` ASC
             LIMIT ' . max(1, min(100, (int) $limit)),
            true,
            false
        );

        return is_array($rows) ? $rows : array();
    }

    /**
     * @param int $idOrder
     * @param string $invoiceId
     * @param string $kind info or review
     * @param string $message
     *
     * @return bool
     */
    public function addNote($idOrder, $invoiceId, $kind, $message)
    {
        return (bool) Db::getInstance()->execute(
            'INSERT INTO `' . _DB_PREFIX_ . 'payvify_note` (`id_order`, `invoice_id`, `kind`, `message`, `created_at`) VALUES ('
            . (int) $idOrder . ', '
            . '\'' . pSQL(substr((string) $invoiceId, 0, 64)) . '\', '
            . '\'' . ($kind === 'review' ? 'review' : 'info') . '\', '
            . '\'' . pSQL(substr((string) $message, 0, 2000)) . '\', '
            . '\'' . self::now() . '\')'
        );
    }

    /**
     * @param int $idOrder
     *
     * @return array[] newest first
     */
    public function notesForOrder($idOrder)
    {
        $rows = Db::getInstance()->executeS(
            'SELECT * FROM `' . _DB_PREFIX_ . 'payvify_note` WHERE `id_order` = ' . (int) $idOrder
            . ' ORDER BY `id_payvify_note` DESC LIMIT 50',
            true,
            false
        );

        return is_array($rows) ? $rows : array();
    }

    /**
     * Server-wide named lock (MySQL GET_LOCK), so that two requests never work
     * on the same order at the same time. Re-entrant within one request: a
     * nested lock() of a name this request already holds returns at once.
     *
     * @param string $name
     * @param int $timeout seconds to wait
     *
     * @return bool true when the lock is held (call unlock() once for each true)
     */
    public function lock($name, $timeout)
    {
        if (isset($this->held[$name])) {
            ++$this->held[$name];

            return true;
        }
        $value = Db::getInstance()->getValue(
            'SELECT GET_LOCK(\'' . pSQL(self::lockName($name)) . '\', ' . max(0, (int) $timeout) . ')',
            false
        );
        if ((string) $value !== '1') {
            return false;
        }
        $this->held[$name] = 1;

        return true;
    }

    /**
     * @param string $name
     */
    public function unlock($name)
    {
        if (!isset($this->held[$name])) {
            return;
        }
        if (--$this->held[$name] > 0) {
            return;
        }
        unset($this->held[$name]);
        Db::getInstance()->getValue('SELECT RELEASE_LOCK(\'' . pSQL(self::lockName($name)) . '\')', false);
    }

    /**
     * @return string current UTC time, "Y-m-d H:i:s"
     */
    public static function now()
    {
        return gmdate('Y-m-d H:i:s');
    }

    /**
     * @param string $name
     *
     * @return string at most 64 characters, unique per database and table prefix
     */
    private static function lockName($name)
    {
        $scope = (defined('_DB_NAME_') ? _DB_NAME_ : '') . '|' . _DB_PREFIX_ . '|' . $name;

        return 'payvify_' . substr(sha1($scope), 0, 40);
    }

    /**
     * @param mixed $value
     * @param int $decimals
     *
     * @return string SQL literal
     */
    private static function decimal($value, $decimals)
    {
        $number = is_numeric($value) ? (float) $value : 0.0;

        return number_format($number, (int) $decimals, '.', '');
    }
}
