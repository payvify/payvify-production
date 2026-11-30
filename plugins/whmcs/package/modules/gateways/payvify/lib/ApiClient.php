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
 * The two Payvify API calls the module makes, over curl:
 *   POST {base}/api/v1/invoices        with the X-Payvify-Key header
 *   GET  {base}/api/v1/invoices/{id}   no authentication
 *
 * Redirects are never followed and TLS certificates are always verified, so an
 * answer really comes from the configured Payvify URL. The API key is sent only
 * in its header and never reaches a log.
 */
final class ApiClient
{
    const CREATE_TIMEOUT = 20;
    const STATUS_TIMEOUT = 10;
    const TEST_TIMEOUT = 15;

    /** @var string */
    private $base;

    /** @var string */
    private $apiKey;

    /** @var callable|null function (string $action, array $request, array $response): void */
    private $logger;

    /**
     * @param string $base normalised Payvify URL, e.g. "https://payvify.io"
     * @param string $apiKey
     * @param callable|null $logger receives request and response summaries (never headers)
     */
    public function __construct($base, $apiKey, $logger = null)
    {
        $this->base = rtrim((string) $base, '/');
        $this->apiKey = (string) $apiKey;
        $this->logger = is_callable($logger) ? $logger : null;
    }

    /**
     * @return string
     */
    public static function userAgent()
    {
        return 'Payvify-WHMCS/' . Module::VERSION;
    }

    /**
     * Creates an invoice.
     *
     * @param array $body the JSON body (amount, amount_currency, order_id, ...)
     *
     * @return array array('status' => int HTTP status or 0, 'data' => array|null, 'error' => string,
     *               'network_error' => bool)
     */
    public function createInvoice(array $body)
    {
        $json = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($json === false) {
            return self::result(0, null, 'The invoice could not be encoded as JSON.', true);
        }
        $response = $this->send('POST', '/api/v1/invoices', $json, true, self::CREATE_TIMEOUT);
        $this->log('Create invoice', $body, $response);

        return $response;
    }

    /**
     * Reads an invoice's status.
     *
     * @param string $invoiceId
     * @param int $timeout seconds
     *
     * @return array same shape as createInvoice()
     */
    public function getInvoice($invoiceId, $timeout = self::STATUS_TIMEOUT)
    {
        if (!Security::isValidInvoiceId($invoiceId)) {
            return self::result(0, null, 'The Payvify invoice id is not valid.', false);
        }
        $response = $this->send('GET', '/api/v1/invoices/' . rawurlencode($invoiceId), null, false, max(1, (int) $timeout));
        $this->log('Get invoice status', array('invoice_id' => $invoiceId), $response);

        return $response;
    }

    /**
     * Sends an empty invoice with the key. 400 (the empty body is refused) means
     * the key was accepted; 401 is an unknown key; 403 a suspended account.
     *
     * @return array array('result' => 'valid'|'invalid_key'|'suspended'|'unreachable', 'status' => int,
     *               'message' => string)
     */
    public function testConnection()
    {
        if (!Settings::isValidApiKey($this->apiKey)) {
            return array(
                'result' => 'invalid_key',
                'status' => 0,
                'message' => 'Enter the API key from Dashboard > Developers on payvify.io (pvf_live_ followed by 48 characters) and save first.',
            );
        }
        if ($this->base === '' || !Settings::isAuthoritativeBase($this->base)) {
            return array(
                'result' => 'unreachable',
                'status' => 0,
                'message' => 'Payvify could not be reached: the Payvify URL is not valid. Use https://payvify.io.',
            );
        }
        $response = $this->send('POST', '/api/v1/invoices', '{}', true, self::TEST_TIMEOUT);
        $this->log('Test connection', array(), $response);
        $status = (int) $response['status'];
        if ($status === 400) {
            return array('result' => 'valid', 'status' => $status, 'message' => 'Connected. Payvify accepted the API key.');
        }
        if ($status === 401) {
            return array('result' => 'invalid_key', 'status' => $status, 'message' => 'Payvify did not accept the API key (401). Copy it again from Dashboard > Developers and save.');
        }
        if ($status === 403) {
            return array('result' => 'suspended', 'status' => $status, 'message' => 'Payvify accepted the key, but the account is suspended (403). Contact Payvify support.');
        }
        $detail = $response['network_error']
            ? ($response['error'] !== '' ? $response['error'] : 'no answer')
            : 'HTTP ' . $status;

        return array('result' => 'unreachable', 'status' => $status, 'message' => 'Payvify could not be reached (' . $detail . ').');
    }

    /**
     * @param string $method
     * @param string $path
     * @param string|null $body JSON
     * @param bool $withKey
     * @param int $timeout
     *
     * @return array
     */
    private function send($method, $path, $body, $withKey, $timeout)
    {
        if ($this->base === '') {
            return self::result(0, null, 'The Payvify URL is not set.', true);
        }
        if (!function_exists('curl_init')) {
            return self::result(0, null, 'The PHP curl extension is not installed.', true);
        }
        $headers = array('Accept: application/json');
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
        }
        if ($withKey) {
            $headers[] = 'X-Payvify-Key: ' . $this->apiKey;
        }
        $ch = curl_init($this->base . $path);
        if ($ch === false) {
            return self::result(0, null, 'curl could not start.', true);
        }
        $options = array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => false,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_USERAGENT => self::userAgent(),
            CURLOPT_TIMEOUT => (int) $timeout,
            CURLOPT_CONNECTTIMEOUT => min(10, (int) $timeout),
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_ENCODING => '',
        );
        if ($method === 'POST') {
            $options[CURLOPT_POST] = true;
            $options[CURLOPT_POSTFIELDS] = (string) $body;
        } else {
            $options[CURLOPT_HTTPGET] = true;
        }
        if (defined('CURLOPT_PROTOCOLS') && defined('CURLPROTO_HTTPS') && defined('CURLPROTO_HTTP')) {
            $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTPS | CURLPROTO_HTTP;
        }
        curl_setopt_array($ch, $options);
        $raw = curl_exec($ch);
        $errno = curl_errno($ch);
        $error = curl_error($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        if (PHP_VERSION_ID < 80000) {
            curl_close($ch);
        }
        unset($ch);

        if ($raw === false || $errno !== 0) {
            return self::result(0, null, $error !== '' ? $error : 'curl error ' . $errno, true);
        }
        $data = json_decode((string) $raw, true);
        $data = is_array($data) ? $data : null;
        $message = '';
        if ($status < 200 || $status >= 300) {
            $message = $data !== null && isset($data['error']) && is_string($data['error'])
                ? Settings::cleanText($data['error'], 300)
                : '';
        }

        return self::result($status, $data, $message, false);
    }

    /**
     * @param string $action
     * @param array $request
     * @param array $response
     */
    private function log($action, array $request, array $response)
    {
        if ($this->logger === null) {
            return;
        }
        try {
            call_user_func($this->logger, $action, $request, $response);
        } catch (\Throwable $e) {
            // A logging problem must never break a payment.
        }
    }

    /**
     * @param int $status
     * @param array|null $data
     * @param string $error
     * @param bool $networkError
     *
     * @return array
     */
    private static function result($status, $data, $error, $networkError)
    {
        return array('status' => (int) $status, 'data' => $data, 'error' => (string) $error, 'network_error' => (bool) $networkError);
    }
}
