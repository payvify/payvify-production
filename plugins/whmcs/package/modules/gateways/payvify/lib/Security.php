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
 * Webhook signatures, timestamps and the tokens that protect the module's own
 * links. Pure PHP.
 *
 * Payvify signs the raw webhook body with HMAC-SHA256, using the full "whsec_..."
 * secret as the key, and sends "X-Payvify-Signature: sha256=<lowercase hex>". The
 * signed body carries an ISO 8601 "timestamp" of the moment it was sent.
 */
final class Security
{
    /** A webhook older or newer than this is refused (replay protection). */
    const MAX_SKEW_SECONDS = 900;

    /**
     * @param string $rawBody
     * @param string $secret
     *
     * @return string
     */
    public static function sign($rawBody, $secret)
    {
        return 'sha256=' . hash_hmac('sha256', (string) $rawBody, (string) $secret);
    }

    /**
     * Constant-time comparison of the signature header with the expected value.
     *
     * @param string $rawBody
     * @param mixed $header value of X-Payvify-Signature, null when missing
     * @param mixed $secret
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

        return hash_equals(self::sign((string) $rawBody, $secret), $header);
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
        if (!preg_match('/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/iD', $value)) {
            return null;
        }
        // Drop the fraction: strtotime() support for it varies between PHP versions.
        $normalized = (string) preg_replace('/\.\d{1,9}/', '', $value);
        if (!preg_match('/(Z|[+-]\d{2}:?\d{2})$/iD', $normalized)) {
            $normalized .= 'Z';
        }
        $time = strtotime($normalized);

        return $time === false ? null : $time;
    }

    /**
     * @param mixed $timestamp
     * @param int $now
     *
     * @return bool true when the timestamp is within 15 minutes of now, either way
     */
    public static function isFresh($timestamp, $now)
    {
        $sentAt = self::parseTimestamp($timestamp);

        return $sentAt !== null && abs((int) $now - $sentAt) <= self::MAX_SKEW_SECONDS;
    }

    /**
     * The token in the module's own links (the Pay now form and the return
     * address): an HMAC of the purpose and the invoice id, keyed with a key
     * derived from the webhook secret, so only links this module made are accepted.
     *
     * @param string $purpose "pay" or "return"
     * @param int $invoiceId
     * @param string $secret the webhook secret
     *
     * @return string
     */
    public static function linkToken($purpose, $invoiceId, $secret)
    {
        $key = hash_hmac('sha256', 'payvify-whmcs-link-v1', (string) $secret);

        return hash_hmac('sha256', (string) $purpose . '|' . (int) $invoiceId, $key);
    }

    /**
     * @param string $purpose
     * @param int $invoiceId
     * @param mixed $token
     * @param mixed $secret
     *
     * @return bool
     */
    public static function checkLinkToken($purpose, $invoiceId, $token, $secret)
    {
        if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/D', $token) || !is_string($secret) || $secret === '' || (int) $invoiceId <= 0) {
            return false;
        }

        return hash_equals(self::linkToken($purpose, $invoiceId, $secret), $token);
    }

    /**
     * Token for the admin actions (Test connection, Check payment status): bound to
     * the action, the admin and the admin's session, keyed with the saved settings.
     *
     * @param string $purpose
     * @param int $adminId
     * @param string $sessionId
     * @param string $keyMaterial Settings::adminKeyMaterial()
     *
     * @return string "" when it cannot be made (no admin, no session or no settings)
     */
    public static function adminToken($purpose, $adminId, $sessionId, $keyMaterial)
    {
        if ((int) $adminId <= 0 || !is_string($sessionId) || $sessionId === '' || !is_string($keyMaterial) || $keyMaterial === '') {
            return '';
        }
        $key = hash_hmac('sha256', 'payvify-whmcs-admin-v1', $keyMaterial);

        return hash_hmac('sha256', (string) $purpose . '|' . (int) $adminId . '|' . $sessionId, $key);
    }

    /**
     * @param string $purpose
     * @param int $adminId
     * @param string $sessionId
     * @param string $keyMaterial
     * @param mixed $token
     *
     * @return bool
     */
    public static function checkAdminToken($purpose, $adminId, $sessionId, $keyMaterial, $token)
    {
        $expected = self::adminToken($purpose, $adminId, $sessionId, $keyMaterial);
        if ($expected === '' || !is_string($token)) {
            return false;
        }

        return hash_equals($expected, $token);
    }

    /**
     * A transaction hash or signature as the networks Payvify supports write them
     * (0x-prefixed hex, plain hex or base58), used as the WHMCS transaction id.
     *
     * @param mixed $value
     *
     * @return bool
     */
    public static function isValidTxHash($value)
    {
        return is_string($value) && preg_match('/^[A-Za-z0-9]{16,128}$/D', $value) === 1;
    }

    /**
     * @param mixed $value a Payvify invoice id such as "inv_0123456789abcdef0123"
     *
     * @return bool
     */
    public static function isValidInvoiceId($value)
    {
        return is_string($value) && preg_match('/^[A-Za-z0-9_-]{4,64}$/D', $value) === 1;
    }
}
