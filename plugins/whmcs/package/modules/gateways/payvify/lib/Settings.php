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
 * The gateway settings as WHMCS stores them, checked and normalised. Pure PHP:
 * WHMCS hands the saved values over in the gateway parameters, this class only
 * decides what is valid, so the rules can be unit-tested.
 */
final class Settings
{
    const DEFAULT_TITLE = 'Pay with crypto';
    const DEFAULT_DESCRIPTION = 'Pay with USDC, USDT, Bitcoin, Ethereum, Solana and more. You choose the coin on the next page; the payment goes straight to the merchant\'s wallet.';
    const DEFAULT_API_BASE = 'https://payvify.io';
    const DESCRIPTION_MAX = 1000;

    /** @var bool the gateway is activated in WHMCS */
    public $active = false;

    /** @var string the Display Name clients see at checkout */
    public $displayName = self::DEFAULT_TITLE;

    /** @var string */
    public $apiKey = '';

    /** @var string */
    public $webhookSecret = '';

    /** @var string normalised origin such as "https://payvify.io", or "" when the saved value is not acceptable */
    public $apiBase = self::DEFAULT_API_BASE;

    /** @var string Rails::CUSTOMER_CHOICE or one "network:COIN" pair */
    public $coins = Rails::CUSTOMER_CHOICE;

    /** @var string plain text shown above the Pay now button */
    public $description = self::DEFAULT_DESCRIPTION;

    /** @var bool */
    public $debug = false;

    /** @var string[] sentences for the admin: what is wrong with the saved settings */
    public $problems = array();

    /**
     * Reads the values getGatewayVariables('payvify') returns.
     *
     * @param array $params
     *
     * @return self
     */
    public static function fromParams(array $params)
    {
        $s = new self();
        $s->active = !empty($params['type']);
        $name = isset($params['name']) ? self::cleanText($params['name'], 128) : '';
        $s->displayName = $name === '' ? self::DEFAULT_TITLE : $name;

        $s->apiKey = isset($params['apiKey']) && is_scalar($params['apiKey']) ? trim((string) $params['apiKey']) : '';
        if ($s->apiKey === '') {
            $s->problems[] = 'The API key is missing. Copy it from Dashboard > Developers on payvify.io.';
        } elseif (!self::isValidApiKey($s->apiKey)) {
            $s->problems[] = 'The API key does not have the expected format: pvf_live_ followed by 48 characters (0-9 and a-f).';
        }

        $s->webhookSecret = isset($params['webhookSecret']) && is_scalar($params['webhookSecret']) ? trim((string) $params['webhookSecret']) : '';
        if ($s->webhookSecret === '') {
            $s->problems[] = 'The webhook secret is missing. Copy it from Dashboard > Developers on payvify.io.';
        } elseif (!self::isValidWebhookSecret($s->webhookSecret)) {
            $s->problems[] = 'The webhook secret does not have the expected format: whsec_ followed by 48 characters (0-9 and a-f).';
        }

        $rawBase = isset($params['apiBase']) && is_scalar($params['apiBase']) ? trim((string) $params['apiBase']) : '';
        $base = self::normalizeApiBase($rawBase === '' ? self::DEFAULT_API_BASE : $rawBase);
        if ($base === null) {
            $s->apiBase = '';
            $s->problems[] = 'The Payvify URL must be an https address with no path, such as https://payvify.io.';
        } else {
            $s->apiBase = $base;
        }

        $coins = isset($params['coins']) && is_string($params['coins']) ? trim($params['coins']) : '';
        if ($coins === '') {
            $coins = Rails::CUSTOMER_CHOICE;
        }
        if (Rails::isValidChoice($coins)) {
            $s->coins = $coins;
        } else {
            $s->coins = Rails::CUSTOMER_CHOICE;
            $s->problems[] = 'The Coins offered setting has an unknown value, so the customer chooses the coin. Choose a value and save.';
        }

        $description = isset($params['description']) ? self::cleanText($params['description'], self::DESCRIPTION_MAX) : '';
        $s->description = $description === '' ? self::DEFAULT_DESCRIPTION : $description;

        $s->debug = isset($params['debug']) && self::isYes($params['debug']);

        return $s;
    }

    /**
     * Errors that stop the settings from being saved (formats only: no network call).
     *
     * @param array $params the submitted values
     *
     * @return string[]
     */
    public static function validationErrors(array $params)
    {
        $errors = array();
        $key = isset($params['apiKey']) && is_scalar($params['apiKey']) ? trim((string) $params['apiKey']) : '';
        if ($key !== '' && !self::isValidApiKey($key)) {
            $errors[] = 'API key: use the key from Dashboard > Developers on payvify.io. It starts with pvf_live_ followed by 48 characters (0-9 and a-f).';
        }
        $secret = isset($params['webhookSecret']) && is_scalar($params['webhookSecret']) ? trim((string) $params['webhookSecret']) : '';
        if ($secret !== '' && !self::isValidWebhookSecret($secret)) {
            $errors[] = 'Webhook secret: use the secret from Dashboard > Developers on payvify.io. It starts with whsec_ followed by 48 characters (0-9 and a-f).';
        }
        $base = isset($params['apiBase']) && is_scalar($params['apiBase']) ? trim((string) $params['apiBase']) : '';
        if ($base !== '' && self::normalizeApiBase($base) === null) {
            $errors[] = 'Payvify URL: enter https://payvify.io (an https address with no path).';
        }
        if (isset($params['coins']) && is_string($params['coins']) && trim($params['coins']) !== '' && !Rails::isValidChoice(trim($params['coins']))) {
            $errors[] = 'Coins offered: choose one of the listed options.';
        }

        return $errors;
    }

    /**
     * @return bool
     */
    public function hasValidApiKey()
    {
        return self::isValidApiKey($this->apiKey);
    }

    /**
     * @return bool
     */
    public function hasValidWebhookSecret()
    {
        return self::isValidWebhookSecret($this->webhookSecret);
    }

    /**
     * @return bool
     */
    public function hasValidApiBase()
    {
        return $this->apiBase !== '' && self::isAuthoritativeBase($this->apiBase);
    }

    /**
     * Everything needed to create invoices: key, secret (signs the pay links and
     * checks webhooks) and a valid Payvify URL.
     *
     * @return bool
     */
    public function canCreateInvoices()
    {
        return $this->active && $this->hasValidApiKey() && $this->hasValidWebhookSecret() && $this->hasValidApiBase();
    }

    /**
     * The status check needs no key, only a trusted Payvify URL.
     *
     * @return bool
     */
    public function canPoll()
    {
        return $this->active && $this->hasValidApiBase();
    }

    /**
     * The saved secrets, for masking in WHMCS logs (they are never put in log data).
     *
     * @return string[]
     */
    public function secrets()
    {
        $out = array();
        foreach (array($this->apiKey, $this->webhookSecret) as $value) {
            if ($value !== '') {
                $out[] = $value;
            }
        }

        return $out;
    }

    /**
     * Key material for the admin action tokens (empty when nothing is configured).
     *
     * @return string
     */
    public function adminKeyMaterial()
    {
        if ($this->apiKey === '' && $this->webhookSecret === '') {
            return '';
        }

        return $this->apiKey . '|' . $this->webhookSecret;
    }

    /**
     * @param mixed $key
     *
     * @return bool
     */
    public static function isValidApiKey($key)
    {
        return is_string($key) && preg_match('/^pvf_live_[a-f0-9]{48}$/D', $key) === 1;
    }

    /**
     * @param mixed $secret
     *
     * @return bool
     */
    public static function isValidWebhookSecret($secret)
    {
        return is_string($secret) && preg_match('/^whsec_[a-f0-9]{48}$/D', $secret) === 1;
    }

    /**
     * Hosts allowed over plain http, for testing against a copy of the API on the same machine.
     *
     * @param mixed $host
     *
     * @return bool
     */
    public static function isLocalTestHost($host)
    {
        return in_array(strtolower((string) $host), array('localhost', '127.0.0.1', 'host.docker.internal'), true);
    }

    /**
     * Normalises the "Payvify URL" setting to an origin such as "https://payvify.io"
     * (no trailing slash, no path, no query).
     *
     * @param mixed $url
     *
     * @return string|null null when the value is not acceptable: https is required,
     *                     except for a local test host over http
     */
    public static function normalizeApiBase($url)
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
        $scheme = strtolower($parts['scheme']);
        $host = strtolower($parts['host']);
        if (!preg_match('/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/D', $host)) {
            return null;
        }
        if ($scheme !== 'https' && !($scheme === 'http' && self::isLocalTestHost($host))) {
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
     * A status answer is trusted only when it comes from the configured Payvify URL
     * over HTTPS (or a local test host). The client never follows redirects, so the
     * answer really comes from this origin.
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
     * A URL the customer may be sent to: http(s), https unless it is a local test host.
     *
     * @param mixed $url
     *
     * @return bool
     */
    public static function isSafeRedirectUrl($url)
    {
        if (!is_string($url) || $url === '' || strlen($url) > 500 || preg_match('/[\s\x00-\x1F\x7F]/', $url)) {
            return false;
        }
        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            return false;
        }
        $scheme = strtolower($parts['scheme']);

        return $scheme === 'https' || ($scheme === 'http' && self::isLocalTestHost($parts['host']));
    }

    /**
     * Plain text: no tags, no control characters, trimmed, limited in length.
     *
     * @param mixed $text
     * @param int $max
     *
     * @return string
     */
    public static function cleanText($text, $max)
    {
        $text = is_scalar($text) ? (string) $text : '';
        $text = strip_tags($text);
        $text = (string) preg_replace('/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/', '', $text);
        $text = trim((string) preg_replace('/\s+/', ' ', $text));

        return self::truncate($text, $max);
    }

    /**
     * @param string $text
     * @param int $max
     *
     * @return string
     */
    public static function truncate($text, $max)
    {
        $text = (string) $text;
        if (function_exists('mb_substr')) {
            return mb_substr($text, 0, $max, 'UTF-8');
        }

        return substr($text, 0, $max);
    }

    /**
     * WHMCS stores a ticked "yesno" field as "on".
     *
     * @param mixed $value
     *
     * @return bool
     */
    public static function isYes($value)
    {
        if ($value === true || $value === 1) {
            return true;
        }

        return is_string($value) && in_array(strtolower(trim($value)), array('on', '1', 'yes', 'true'), true);
    }
}
