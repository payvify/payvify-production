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
 * Defaults and validation rules for the module settings. Pure PHP: the
 * module class reads and writes PrestaShop's Configuration, this class only
 * decides what is valid, so the rules can be unit-tested.
 */
class PayvifySettings
{
    const DEFAULT_TITLE = 'Pay with crypto';
    const DEFAULT_DESCRIPTION = 'Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant\'s wallet.';
    const DEFAULT_API_BASE = 'https://payvify.io';
    const TITLE_MAX = 128;
    const DESCRIPTION_MAX = 1000;

    /**
     * @param mixed $key
     *
     * @return bool
     */
    public static function isValidApiKey($key)
    {
        return is_string($key) && preg_match('/^pvf_live_[a-f0-9]{48}$/', $key) === 1;
    }

    /**
     * @param mixed $secret
     *
     * @return bool
     */
    public static function isValidWebhookSecret($secret)
    {
        return is_string($secret) && preg_match('/^whsec_[a-f0-9]{48}$/', $secret) === 1;
    }

    /**
     * Hosts allowed over plain http, for testing against a local Payvify API.
     *
     * @param string $host
     *
     * @return bool
     */
    public static function isLocalTestHost($host)
    {
        return in_array(strtolower((string) $host), array('localhost', '127.0.0.1', 'host.docker.internal'), true);
    }

    /**
     * Normalises the "Payvify URL" setting to an origin such as
     * "https://payvify.io" (no trailing slash, no path).
     *
     * @param mixed $url
     *
     * @return string|null null when the value is not an acceptable origin: https is
     *                     required, except for a local test host over http
     */
    public static function normalizeApiBase($url)
    {
        if (!is_string($url)) {
            return null;
        }
        $url = trim($url);
        if ($url === '' || strlen($url) > 200) {
            return null;
        }
        $url = rtrim($url, '/');
        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return null;
        }
        if (isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) {
            return null;
        }
        if (isset($parts['path']) && $parts['path'] !== '' && $parts['path'] !== '/') {
            return null;
        }
        $scheme = strtolower($parts['scheme']);
        $host = strtolower($parts['host']);
        if (!preg_match('/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/', $host)) {
            return null;
        }
        if ($scheme !== 'https' && !($scheme === 'http' && self::isLocalTestHost($host))) {
            return null;
        }
        $port = '';
        if (isset($parts['port'])) {
            $portNumber = (int) $parts['port'];
            if ($portNumber < 1 || $portNumber > 65535) {
                return null;
            }
            $port = ':' . $portNumber;
        }

        return $scheme . '://' . $host . $port;
    }

    /**
     * A status answer is trusted only when it comes from the configured Payvify
     * URL over HTTPS (or a local test host). The module never follows
     * redirects, so the answer really comes from this origin.
     *
     * @param mixed $base
     *
     * @return bool
     */
    public static function isAuthoritativeBase($base)
    {
        return is_string($base) && $base !== '' && self::normalizeApiBase($base) === $base;
    }

    /**
     * Plain text for the checkout title or description: no tags, trimmed, limited in length.
     *
     * @param mixed $text
     * @param int $max
     *
     * @return string
     */
    public static function cleanText($text, $max)
    {
        $text = is_scalar($text) ? (string) $text : '';
        $text = trim(strip_tags($text));
        $text = preg_replace('/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/', '', $text);
        if (function_exists('mb_substr')) {
            return mb_substr($text, 0, $max, 'UTF-8');
        }

        return substr($text, 0, $max);
    }

    /**
     * Validates a settings form submission.
     *
     * The API key and the webhook secret are password fields that are never sent back
     * to the browser, so an empty value keeps the saved one.
     *
     * @param array $input posted values: enabled, debug, api_key, webhook_secret, api_base, coins,
     *                     titles and descriptions (both array id_lang => text)
     * @param array $saved the values saved now: api_key, webhook_secret, api_base, coins
     *
     * @return array array('values' => array, 'errors' => list of error codes); nothing must be
     *               saved when the error list is not empty
     */
    public static function validate(array $input, array $saved)
    {
        $errors = array();
        $values = array(
            'enabled' => !empty($input['enabled']) ? 1 : 0,
            'debug' => !empty($input['debug']) ? 1 : 0,
        );

        $key = isset($input['api_key']) && is_string($input['api_key']) ? trim($input['api_key']) : '';
        if ($key === '') {
            $values['api_key'] = isset($saved['api_key']) ? (string) $saved['api_key'] : '';
        } elseif (self::isValidApiKey($key)) {
            $values['api_key'] = $key;
        } else {
            $errors[] = 'api_key_format';
        }

        $secret = isset($input['webhook_secret']) && is_string($input['webhook_secret']) ? trim($input['webhook_secret']) : '';
        if ($secret === '') {
            $values['webhook_secret'] = isset($saved['webhook_secret']) ? (string) $saved['webhook_secret'] : '';
        } elseif (self::isValidWebhookSecret($secret)) {
            $values['webhook_secret'] = $secret;
        } else {
            $errors[] = 'webhook_secret_format';
        }

        $rawBase = isset($input['api_base']) && is_string($input['api_base']) ? $input['api_base'] : '';
        if (trim($rawBase) === '') {
            $rawBase = self::DEFAULT_API_BASE;
        }
        $base = self::normalizeApiBase($rawBase);
        if ($base === null) {
            $errors[] = 'api_base';
        } else {
            $values['api_base'] = $base;
        }

        $coins = isset($input['coins']) && is_string($input['coins']) && $input['coins'] !== '' ? $input['coins'] : PayvifyRails::CUSTOMER_CHOICE;
        if (PayvifyRails::isValidChoice($coins)) {
            $values['coins'] = $coins;
        } else {
            $errors[] = 'coins';
        }

        $values['titles'] = array();
        $titles = isset($input['titles']) && is_array($input['titles']) ? $input['titles'] : array();
        foreach ($titles as $idLang => $title) {
            $clean = self::cleanText($title, self::TITLE_MAX);
            $values['titles'][(int) $idLang] = $clean === '' ? self::DEFAULT_TITLE : $clean;
        }
        $values['descriptions'] = array();
        $descriptions = isset($input['descriptions']) && is_array($input['descriptions']) ? $input['descriptions'] : array();
        foreach ($descriptions as $idLang => $description) {
            $clean = self::cleanText($description, self::DESCRIPTION_MAX);
            $values['descriptions'][(int) $idLang] = $clean === '' ? self::DEFAULT_DESCRIPTION : $clean;
        }

        return array('values' => $values, 'errors' => $errors);
    }
}
