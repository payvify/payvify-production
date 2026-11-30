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
 * Minimal client for the Payvify API (cURL). Redirects are never followed
 * and TLS certificates are always verified, so an answer can only come from
 * the configured Payvify URL. A transport callable can replace cURL in tests.
 */
class PayvifyApiClient
{
    const CREATE_TIMEOUT = 20;
    const STATUS_TIMEOUT = 10;

    /** @var string */
    private $base;
    /** @var string */
    private $apiKey;
    /** @var string */
    private $userAgent;
    /** @var callable|null */
    private $transport;

    /**
     * @param string $base normalised Payvify URL, e.g. https://payvify.io
     * @param string $apiKey
     * @param string $userAgent e.g. Payvify-PrestaShop/1.0.0
     * @param callable|null $transport function ($method, $url, array $headers, $body, $timeout): array
     *                                 returning array('status' => int, 'body' => string, 'error' => string)
     */
    public function __construct($base, $apiKey, $userAgent, $transport = null)
    {
        $this->base = rtrim((string) $base, '/');
        $this->apiKey = (string) $apiKey;
        $this->userAgent = (string) $userAgent;
        $this->transport = $transport;
    }

    /**
     * POST /api/v1/invoices.
     *
     * @param array $payload
     *
     * @return array see request()
     */
    public function createInvoice(array $payload)
    {
        $json = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($json === false) {
            return array('status' => 0, 'body' => null, 'raw' => '', 'error' => 'The invoice request could not be encoded as JSON.');
        }

        return $this->request('POST', '/api/v1/invoices', $json, true, self::CREATE_TIMEOUT);
    }

    /**
     * GET /api/v1/invoices/{id} (no authentication).
     *
     * @param string $invoiceId
     * @param int $timeout seconds
     *
     * @return array see request()
     */
    public function getInvoice($invoiceId, $timeout = self::STATUS_TIMEOUT)
    {
        if (!self::isInvoiceId($invoiceId)) {
            return array('status' => 0, 'body' => null, 'raw' => '', 'error' => 'Invalid invoice id.');
        }

        return $this->request('GET', '/api/v1/invoices/' . rawurlencode($invoiceId), null, false, (int) $timeout);
    }

    /**
     * Sends an empty invoice request with the key. Payvify checks the key
     * before the body, so 400 (the body is invalid) proves the key works.
     *
     * @return string valid | invalid_key | suspended | unreachable
     */
    public function testConnection()
    {
        $response = $this->request('POST', '/api/v1/invoices', '{}', true, self::STATUS_TIMEOUT);
        switch ((int) $response['status']) {
            case 400:
                return 'valid';
            case 401:
                return 'invalid_key';
            case 403:
                return 'suspended';
            default:
                return 'unreachable';
        }
    }

    /**
     * @param mixed $value
     *
     * @return bool
     */
    public static function isInvoiceId($value)
    {
        return is_string($value) && preg_match('/^inv_[A-Za-z0-9]{8,64}$/', $value) === 1;
    }

    /**
     * One line describing a failed answer, for the admin log. Never contains the key.
     *
     * @param array $response
     *
     * @return string
     */
    public static function describeError(array $response)
    {
        $status = isset($response['status']) ? (int) $response['status'] : 0;
        if ($status === 0) {
            $error = isset($response['error']) && $response['error'] !== '' ? $response['error'] : 'no answer';

            return 'Payvify could not be reached (' . $error . ')';
        }
        $text = 'HTTP ' . $status;
        $body = isset($response['body']) && is_array($response['body']) ? $response['body'] : array();
        if (isset($body['error']) && is_scalar($body['error'])) {
            $text .= ': ' . (string) $body['error'];
        }
        if (isset($body['code']) && is_scalar($body['code'])) {
            $text .= ' [' . (string) $body['code'] . ']';
        }
        if (isset($body['issues']) && is_array($body['issues'])) {
            $parts = array();
            foreach ($body['issues'] as $field => $messages) {
                $messages = is_array($messages) ? $messages : array($messages);
                $flat = array();
                foreach ($messages as $message) {
                    if (is_scalar($message)) {
                        $flat[] = (string) $message;
                    }
                }
                $parts[] = $field . ': ' . implode(', ', $flat);
            }
            if ($parts) {
                $text .= ' (' . implode('; ', $parts) . ')';
            }
        }

        return substr($text, 0, 500);
    }

    /**
     * @param string $method
     * @param string $path
     * @param string|null $body JSON
     * @param bool $withKey
     * @param int $timeout
     *
     * @return array array('status' => int (0 when nothing came back), 'body' => array|null (decoded JSON),
     *               'raw' => string, 'error' => string)
     */
    private function request($method, $path, $body, $withKey, $timeout)
    {
        $url = $this->base . $path;
        $headers = array(
            'Accept: application/json',
            'User-Agent: ' . $this->userAgent,
        );
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
        }
        if ($withKey) {
            $headers[] = 'X-Payvify-Key: ' . $this->apiKey;
        }

        if ($this->transport !== null) {
            $result = call_user_func($this->transport, $method, $url, $headers, $body, $timeout);
        } else {
            $result = $this->curl($method, $url, $headers, $body, $timeout);
        }
        $status = isset($result['status']) ? (int) $result['status'] : 0;
        $raw = isset($result['body']) ? (string) $result['body'] : '';
        $decoded = $raw !== '' ? json_decode($raw, true) : null;

        return array(
            'status' => $status,
            'body' => is_array($decoded) ? $decoded : null,
            'raw' => substr($raw, 0, 2000),
            'error' => isset($result['error']) ? (string) $result['error'] : '',
        );
    }

    /**
     * @param string $method
     * @param string $url
     * @param array $headers
     * @param string|null $body
     * @param int $timeout
     *
     * @return array
     */
    private function curl($method, $url, array $headers, $body, $timeout)
    {
        if (!function_exists('curl_init')) {
            return array('status' => 0, 'body' => '', 'error' => 'the cURL extension is not installed');
        }
        $ch = curl_init($url);
        $options = array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_MAXREDIRS => 0,
            CURLOPT_CONNECTTIMEOUT => min(10, max(1, (int) $timeout)),
            CURLOPT_TIMEOUT => max(1, (int) $timeout),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HEADER => false,
        );
        if (defined('CURLOPT_PROTOCOLS') && defined('CURLPROTO_HTTPS') && defined('CURLPROTO_HTTP')) {
            $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTPS | CURLPROTO_HTTP;
        }
        if ($body !== null) {
            $options[CURLOPT_POSTFIELDS] = $body;
        }
        curl_setopt_array($ch, $options);
        $response = curl_exec($ch);
        $error = '';
        if ($response === false) {
            $error = curl_error($ch);
            $response = '';
        }
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if (PHP_VERSION_ID < 80000) {
            // From PHP 8 the handle is an object freed automatically; curl_close() is deprecated in 8.5.
            curl_close($ch);
        }

        return array('status' => $response === '' && $error !== '' ? 0 : $status, 'body' => (string) $response, 'error' => $error);
    }
}
