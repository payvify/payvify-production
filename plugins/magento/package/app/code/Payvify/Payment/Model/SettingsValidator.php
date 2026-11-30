<?php
/**
 * Payvify crypto payments for Magento 2.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT License. See LICENSE.txt in this module.
 * @link      https://payvify.io/integrations/magento
 */

declare(strict_types=1);

namespace Payvify\Payment\Model;

/**
 * Defaults and validation rules for the module settings.
 *
 * Pure PHP (no Magento classes): the configuration backend models and the
 * Config reader call it, so the rules can be unit-tested on their own.
 */
class SettingsValidator
{
    public const DEFAULT_TITLE = 'Pay with crypto';

    public const DEFAULT_DESCRIPTION = 'Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant\'s wallet.';

    public const DEFAULT_API_BASE = 'https://payvify.io';

    public const TITLE_MAX = 128;

    public const DESCRIPTION_MAX = 1000;

    /** Hosts allowed over plain http, only for testing against a local Payvify API. */
    public const LOCAL_TEST_HOSTS = ['localhost', '127.0.0.1', 'host.docker.internal'];

    /**
     * @param mixed $key
     */
    public function isValidApiKey($key): bool
    {
        return is_string($key) && preg_match('/^pvf_live_[a-f0-9]{48}$/', $key) === 1;
    }

    /**
     * @param mixed $secret
     */
    public function isValidWebhookSecret($secret): bool
    {
        return is_string($secret) && preg_match('/^whsec_[a-f0-9]{48}$/', $secret) === 1;
    }

    /**
     * Magento shows a saved password field as asterisks; posting them back means "unchanged".
     *
     * @param mixed $value
     */
    public function isObscured($value): bool
    {
        return is_string($value) && preg_match('/^\*+$/', $value) === 1;
    }

    public function isLocalTestHost(string $host): bool
    {
        return in_array(strtolower($host), self::LOCAL_TEST_HOSTS, true);
    }

    /**
     * Normalises the "Payvify URL" setting to an origin such as "https://payvify.io":
     * scheme and host in lower case, an explicit port kept, no trailing slash.
     *
     * @param mixed $url
     * @return string|null null when the value is not acceptable: https is required, except
     *         for a local test host over http; no path, query, fragment or credentials
     */
    public function normalizeBaseUrl($url): ?string
    {
        if (!is_string($url)) {
            return null;
        }
        $url = trim($url);
        if ($url === '' || strlen($url) > 200 || preg_match('/[\s\x00-\x1F\x7F]/', $url)) {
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
        $scheme = strtolower((string) $parts['scheme']);
        $host = strtolower((string) $parts['host']);
        if (preg_match('/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/', $host) !== 1) {
            return null;
        }
        if ($scheme !== 'https' && !($scheme === 'http' && $this->isLocalTestHost($host))) {
            return null;
        }
        $port = '';
        if (isset($parts['port'])) {
            $number = (int) $parts['port'];
            if ($number < 1 || $number > 65535) {
                return null;
            }
            $port = ':' . $number;
        }

        return $scheme . '://' . $host . $port;
    }

    /**
     * A status answer is applied only when it comes from the configured Payvify URL
     * over HTTPS (or a local test host while testing). Requests never follow
     * redirects, so the answer really comes from this origin.
     *
     * @param mixed $base
     */
    public function isAuthoritativeBase($base): bool
    {
        return is_string($base) && $base !== '' && $this->normalizeBaseUrl($base) === $base;
    }

    /**
     * The payment page Payvify returns must be an absolute https URL; plain http is
     * accepted only while the module talks to a local test API.
     *
     * @param mixed $url
     */
    public function isAllowedPaymentUrl($url, string $base): bool
    {
        if (!is_string($url) || $url === '' || strlen($url) > 500 || preg_match('/[\s\x00-\x1F\x7F]/', $url)) {
            return false;
        }
        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return false;
        }
        if (isset($parts['user']) || isset($parts['pass'])) {
            return false;
        }
        $scheme = strtolower((string) $parts['scheme']);
        if ($scheme === 'https') {
            return true;
        }
        $baseHost = (string) parse_url($base, PHP_URL_HOST);

        return $scheme === 'http'
            && strpos($base, 'http://') === 0
            && $this->isLocalTestHost($baseHost)
            && $this->isLocalTestHost((string) $parts['host']);
    }

    /**
     * Plain text for the checkout title or description: no tags, no control
     * characters, trimmed and limited in length; empty falls back to the default.
     *
     * @param mixed $text
     */
    public function cleanText($text, int $max, string $default): string
    {
        $text = is_scalar($text) ? (string) $text : '';
        $text = trim(strip_tags($text));
        $text = (string) preg_replace('/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/u', '', $text);
        if ($text === '') {
            return $default;
        }
        if (function_exists('mb_substr')) {
            return mb_substr($text, 0, $max, 'UTF-8');
        }

        return substr($text, 0, $max);
    }
}
