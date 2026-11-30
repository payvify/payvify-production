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
 * Writes to PrestaShop's log (Advanced Parameters > Logs), prefixed "Payvify:".
 *
 * Problems the merchant has to know about (API errors, refused webhooks,
 * payments that need a review) are always written. Routine steps are written
 * only when "Debug log" is on. API keys and webhook secrets are masked in
 * every message, whatever the caller passes.
 */
class PayvifyLogger
{
    /** @var bool */
    private $debug;
    /** @var callable|null test hook: function ($severity, $message, $objectType, $objectId) */
    private $writer;

    /**
     * @param bool $debug
     * @param callable|null $writer
     */
    public function __construct($debug, $writer = null)
    {
        $this->debug = (bool) $debug;
        $this->writer = $writer;
    }

    /**
     * @param string $message
     * @param string|null $objectType e.g. "Order" to link the log line to an order
     * @param int|null $objectId
     * @param bool $once write an identical message only once (PrestaShop skips duplicates),
     *                   for messages anyone on the internet could trigger again and again
     */
    public function warning($message, $objectType = null, $objectId = null, $once = false)
    {
        $this->write(2, $message, $objectType, $objectId, $once);
    }

    /**
     * @param string $message
     * @param string|null $objectType
     * @param int|null $objectId
     */
    public function error($message, $objectType = null, $objectId = null)
    {
        $this->write(3, $message, $objectType, $objectId);
    }

    /**
     * @param string $message
     * @param string|null $objectType
     * @param int|null $objectId
     */
    public function debug($message, $objectType = null, $objectId = null)
    {
        if ($this->debug) {
            $this->write(1, $message, $objectType, $objectId);
        }
    }

    /**
     * Masks secrets and removes the characters some PrestaShop versions refuse in log messages.
     *
     * @param mixed $message
     *
     * @return string
     */
    public static function clean($message)
    {
        $message = is_scalar($message) ? (string) $message : '';
        $message = preg_replace('/pvf_live_[A-Za-z0-9]+/', 'pvf_live_(hidden)', $message);
        $message = preg_replace('/whsec_[A-Za-z0-9]+/', 'whsec_(hidden)', $message);
        $message = preg_replace('/sha256=[a-f0-9]{16,}/i', 'sha256=(hidden)', $message);
        $message = str_replace(array('<', '>', '{', '}'), array('(', ')', '(', ')'), $message);
        $message = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', ' ', $message);

        return substr($message, 0, 1000);
    }

    /**
     * @param int $severity 1 information, 2 warning, 3 error
     * @param string $message
     * @param string|null $objectType
     * @param int|null $objectId
     * @param bool $once
     */
    private function write($severity, $message, $objectType, $objectId, $once = false)
    {
        $line = 'Payvify: ' . self::clean($message);
        if ($this->writer !== null) {
            call_user_func($this->writer, $severity, $line, $objectType, $objectId);

            return;
        }
        if (!class_exists('PrestaShopLogger')) {
            return;
        }
        try {
            PrestaShopLogger::addLog($line, (int) $severity, null, $objectType, $objectId ? (int) $objectId : null, !$once);
        } catch (Throwable $e) {
            // Logging must never break a payment flow.
        }
    }
}
