<?php
/**
 * Payvify crypto payments for WHMCS.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.txt in this folder's parent.
 * @link      https://payvify.io/integrations/whmcs
 */
namespace Payvify\Whmcs;

if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

/**
 * The table that links each WHMCS invoice to the Payvify invoices made for it
 * (one row per Payvify invoice; a WHMCS invoice gets a new one only when the
 * previous one expired or the balance changed).
 *
 * Status of a row:
 *   pending     waiting for the customer
 *   confirming  a payment was seen, waiting for confirmations
 *   paid        the payment was recorded on the WHMCS invoice
 *   expired     Payvify expired it without a payment (a late payment can still settle it)
 *   superseded  replaced by a newer Payvify invoice (still accepted if it is paid)
 *   review      a payment arrived that was not recorded automatically; see note
 *
 * Every date is stored in UTC as "Y-m-d H:i:s".
 */
final class Store
{
    const TABLE = 'mod_payvify_invoices';

    /** Rows a payment may still be recorded for. */
    const CLAIMABLE = array('pending', 'confirming', 'expired', 'superseded');

    /** Rows whose Payvify invoice may still be open for the customer. */
    const OPEN = array('pending', 'confirming');

    /** @var bool */
    private static $ready = false;

    /**
     * @return bool
     */
    public static function tableExists()
    {
        if (self::$ready) {
            return true;
        }
        $db = Platform::db();

        return (bool) $db::schema()->hasTable(self::TABLE);
    }

    /**
     * Creates the table the first time it is needed.
     */
    public static function ensureTable()
    {
        if (self::$ready) {
            return;
        }
        $db = Platform::db();
        if (!$db::schema()->hasTable(self::TABLE)) {
            try {
                $db::schema()->create(self::TABLE, function ($table) {
                    $table->increments('id');
                    $table->unsignedInteger('whmcs_invoice_id');
                    $table->string('payvify_invoice_id', 64);
                    $table->string('payment_url', 500);
                    $table->dateTime('expires_at')->nullable();
                    $table->decimal('amount', 16, 2);
                    $table->string('amount_currency', 3);
                    $table->decimal('rate', 24, 12)->default(1);
                    $table->decimal('invoice_amount', 16, 2);
                    $table->string('invoice_currency', 10);
                    $table->string('status', 16)->default('pending');
                    $table->string('tx_hash', 128)->nullable();
                    $table->string('network', 32)->nullable();
                    $table->string('coin', 16)->nullable();
                    $table->string('pay_amount', 64)->nullable();
                    $table->string('note', 500)->nullable();
                    $table->dateTime('last_checked_at')->nullable();
                    $table->dateTime('created_at');
                    $table->dateTime('updated_at')->nullable();
                    $table->unique('payvify_invoice_id');
                    $table->index('whmcs_invoice_id');
                    $table->index(array('status', 'created_at'));
                });
            } catch (\Exception $e) {
                // Two requests may race to create it; only a table that is still missing is an error.
                if (!$db::schema()->hasTable(self::TABLE)) {
                    throw $e;
                }
            }
        }
        self::$ready = true;
    }

    /**
     * Forgets that the table was checked (tests only).
     */
    public static function resetCache()
    {
        self::$ready = false;
    }

    /**
     * @param int $time Unix time
     *
     * @return string
     */
    public static function time($time)
    {
        return gmdate('Y-m-d H:i:s', (int) $time);
    }

    /**
     * @param mixed $value a stored date
     *
     * @return int|null Unix time
     */
    public static function toUnix($value)
    {
        if (!is_string($value) || $value === '') {
            return null;
        }
        $time = strtotime($value . ' UTC');

        return $time === false ? null : $time;
    }

    /**
     * @param array $row
     *
     * @return int the new row id
     */
    public static function insert(array $row)
    {
        $db = Platform::db();

        return (int) $db::table(self::TABLE)->insertGetId($row);
    }

    /**
     * @param int $id
     *
     * @return array|null
     */
    public static function find($id)
    {
        $db = Platform::db();
        $row = $db::table(self::TABLE)->where('id', (int) $id)->first();

        return $row ? self::toArray($row) : null;
    }

    /**
     * @param string $payvifyInvoiceId
     *
     * @return array|null
     */
    public static function findByPayvifyId($payvifyInvoiceId)
    {
        $db = Platform::db();
        $row = $db::table(self::TABLE)->where('payvify_invoice_id', (string) $payvifyInvoiceId)->first();

        return $row ? self::toArray($row) : null;
    }

    /**
     * The rows of one WHMCS invoice, newest first.
     *
     * @param int $whmcsInvoiceId
     * @param int $limit
     *
     * @return array[]
     */
    public static function forInvoice($whmcsInvoiceId, $limit = 10)
    {
        $db = Platform::db();
        $rows = $db::table(self::TABLE)
            ->where('whmcs_invoice_id', (int) $whmcsInvoiceId)
            ->orderBy('id', 'desc')
            ->limit(max(1, (int) $limit))
            ->get();

        return self::toArrays($rows);
    }

    /**
     * @param int $id
     * @param array $changes
     * @param int $now
     *
     * @return int rows changed
     */
    public static function update($id, array $changes, $now)
    {
        $db = Platform::db();
        $changes['updated_at'] = self::time($now);

        return (int) $db::table(self::TABLE)->where('id', (int) $id)->update($changes);
    }

    /**
     * Changes a row only while it is in one of the given states: the change that
     * wins when a webhook and a status check race for the same payment.
     *
     * @param int $id
     * @param string[] $fromStatuses
     * @param array $changes must include a new 'status'
     * @param int $now
     *
     * @return bool true when this call changed the row
     */
    public static function transition($id, array $fromStatuses, array $changes, $now)
    {
        $db = Platform::db();
        $changes['updated_at'] = self::time($now);
        $count = $db::table(self::TABLE)
            ->where('id', (int) $id)
            ->whereIn('status', array_values($fromStatuses))
            ->update($changes);

        return (int) $count === 1;
    }

    /**
     * Marks the other pending rows of a WHMCS invoice as replaced by a newer one.
     *
     * @param int $whmcsInvoiceId
     * @param int $keepId
     * @param int $now
     *
     * @return int rows changed
     */
    public static function supersedeOthers($whmcsInvoiceId, $keepId, $now)
    {
        $db = Platform::db();

        return (int) $db::table(self::TABLE)
            ->where('whmcs_invoice_id', (int) $whmcsInvoiceId)
            ->where('id', '!=', (int) $keepId)
            ->where('status', 'pending')
            ->update(array('status' => 'superseded', 'updated_at' => self::time($now)));
    }

    /**
     * Rows for the status check, least recently checked first.
     *
     * @param string[] $statuses
     * @param string $createdAfter stored date
     * @param string $checkedBefore stored date
     * @param int $limit
     *
     * @return array[]
     */
    public static function candidates(array $statuses, $createdAfter, $checkedBefore, $limit)
    {
        $db = Platform::db();
        $rows = $db::table(self::TABLE)
            ->whereIn('status', array_values($statuses))
            ->where('created_at', '>=', (string) $createdAfter)
            ->where('last_checked_at', '<=', (string) $checkedBefore)
            ->orderBy('last_checked_at', 'asc')
            ->orderBy('id', 'desc')
            ->limit(max(1, (int) $limit))
            ->get();

        return self::toArrays($rows);
    }

    /**
     * @param mixed $rows a Collection or an array of objects
     *
     * @return array[]
     */
    private static function toArrays($rows)
    {
        $out = array();
        if (is_array($rows) || $rows instanceof \Traversable) {
            foreach ($rows as $row) {
                $out[] = self::toArray($row);
            }
        }

        return $out;
    }

    /**
     * @param mixed $row
     *
     * @return array
     */
    private static function toArray($row)
    {
        return is_array($row) ? $row : get_object_vars($row);
    }
}
