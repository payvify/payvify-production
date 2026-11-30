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
 * Checks that a webhook really comes from Payvify and is fresh. Pure PHP.
 *
 * Payvify signs the raw request body with HMAC-SHA256, using the full
 * "whsec_..." webhook secret as the key, and sends
 * "X-Payvify-Signature: sha256=<lowercase hex>". The signed body carries an
 * ISO 8601 "timestamp" of the moment it was sent.
 */
class PayvifyWebhookVerifier
{
    /** A webhook older or newer than this is refused (replay protection). */
    const MAX_SKEW_SECONDS = 900;

    /**
     * @param string $rawBody
     * @param string $secret
     *
     * @return string
     */
    public static function expectedSignature($rawBody, $secret)
    {
        return 'sha256=' . hash_hmac('sha256', (string) $rawBody, (string) $secret);
    }

    /**
     * Constant-time comparison of the signature header with the expected value.
     *
     * @param string $rawBody
     * @param mixed $header value of X-Payvify-Signature, null when missing
     * @param string $secret
     *
     * @return bool
     */
    public static function isValidSignature($rawBody, $header, $secret)
    {
        if (!is_string($header) || !is_string($secret) || $secret === '') {
            return false;
        }
        $header = strtolower(trim($header));
        if ($header === '') {
            return false;
        }

        return hash_equals(self::expectedSignature($rawBody, $secret), $header);
    }

    /**
     * Parses an ISO 8601 timestamp such as "2026-11-30T10:15:00.123Z".
     *
     * @param mixed $value
     *
     * @return int|null Unix time, or null when the value is not a date
     */
    public static function parseTimestamp($value)
    {
        if (!is_string($value) || $value === '' || strlen($value) > 64) {
            return null;
        }
        if (!preg_match('/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/i', $value)) {
            return null;
        }
        // Drop the fraction: strtotime() support for it varies between PHP versions.
        $normalized = preg_replace('/\.\d{1,9}/', '', $value);
        $time = strtotime($normalized);

        return $time === false ? null : $time;
    }

    /**
     * Runs every check in order: method, signature (before anything else is
     * read), JSON, timestamp window, required fields.
     *
     * @param string $method HTTP method
     * @param string $rawBody raw request body
     * @param mixed $signatureHeader X-Payvify-Signature, null when missing
     * @param string $secret the webhook secret saved in the module
     * @param int $now Unix time
     *
     * @return array array('ok' => bool, 'status' => int HTTP status, 'error' => string, 'payload' => array)
     */
    public static function verify($method, $rawBody, $signatureHeader, $secret, $now)
    {
        if (strtoupper((string) $method) !== 'POST') {
            return self::refuse(405, 'Use POST.');
        }
        if (!is_string($secret) || $secret === '') {
            return self::refuse(401, 'The webhook secret is not set in the Payvify module settings.');
        }
        if (!self::isValidSignature((string) $rawBody, $signatureHeader, $secret)) {
            return self::refuse(401, 'Invalid signature.');
        }
        $payload = json_decode((string) $rawBody, true);
        if (!is_array($payload)) {
            return self::refuse(400, 'Malformed JSON.');
        }
        $sentAt = isset($payload['timestamp']) ? self::parseTimestamp($payload['timestamp']) : null;
        if ($sentAt === null) {
            return self::refuse(400, 'Missing or invalid timestamp.');
        }
        if (abs((int) $now - $sentAt) > self::MAX_SKEW_SECONDS) {
            return self::refuse(400, 'Stale timestamp: more than 15 minutes from the time on this server.');
        }
        if (!isset($payload['invoice_id']) || !is_string($payload['invoice_id']) || $payload['invoice_id'] === '') {
            return self::refuse(400, 'Missing invoice_id.');
        }
        if (!isset($payload['order_id']) || !is_scalar($payload['order_id']) || (string) $payload['order_id'] === '') {
            return self::refuse(400, 'Missing order_id.');
        }

        return array('ok' => true, 'status' => 200, 'error' => '', 'payload' => $payload);
    }

    /**
     * @param int $status
     * @param string $error
     *
     * @return array
     */
    private static function refuse($status, $error)
    {
        return array('ok' => false, 'status' => $status, 'error' => $error, 'payload' => array());
    }
}
