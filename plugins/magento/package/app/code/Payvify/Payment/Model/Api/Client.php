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

namespace Payvify\Payment\Model\Api;

use Magento\Framework\HTTP\Client\CurlFactory;
use Payvify\Payment\Model\Config;

/**
 * The two Payvify API calls the module makes:
 *  - POST {base}/api/v1/invoices with the X-Payvify-Key header (create an invoice);
 *  - GET  {base}/api/v1/invoices/{invoice_id}, no key (read its status).
 *
 * A new Magento curl client is created for every request (the shared instance
 * could carry headers set by other code). Redirects are never followed and only
 * http and https are allowed, so an answer always comes from the configured
 * Payvify URL. The API key is sent only in its header and never logged.
 */
class Client
{
    public const CREATE_TIMEOUT = 20;

    public const STATUS_TIMEOUT = 10;

    public const TEST_TIMEOUT = 15;

    private const CONNECT_TIMEOUT = 10;

    /** Payvify answers are a few kilobytes; anything far larger is not a Payvify answer. */
    private const MAX_BODY_BYTES = 1048576;

    /** @var CurlFactory */
    private $curlFactory;

    public function __construct(CurlFactory $curlFactory)
    {
        $this->curlFactory = $curlFactory;
    }

    /**
     * @param array<string, mixed> $payload
     * @return array{status: int, body: array<string, mixed>|null, error: string}
     */
    public function createInvoice(string $base, string $apiKey, array $payload): array
    {
        $json = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        if (!is_string($json)) {
            return ['status' => 0, 'body' => null, 'error' => 'The invoice request could not be encoded.'];
        }

        return $this->request('POST', $base . '/api/v1/invoices', $json, [
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
            'X-Payvify-Key' => $apiKey,
        ], self::CREATE_TIMEOUT);
    }

    /**
     * @return array{status: int, body: array<string, mixed>|null, error: string}
     */
    public function getInvoice(string $base, string $invoiceId, int $timeout = self::STATUS_TIMEOUT): array
    {
        return $this->request('GET', $base . '/api/v1/invoices/' . rawurlencode($invoiceId), null, [
            'Accept' => 'application/json',
        ], $timeout);
    }

    /**
     * Sends an empty invoice request with the key and reads the answer: Payvify checks the
     * key before the request body, so 400 (the empty body is refused) means the key is valid.
     *
     * @return array{result: string, status: int, error: string} result is one of
     *         valid, invalid_key, suspended, unreachable
     */
    public function testConnection(string $base, string $apiKey): array
    {
        $response = $this->request('POST', $base . '/api/v1/invoices', '{}', [
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
            'X-Payvify-Key' => $apiKey,
        ], self::TEST_TIMEOUT);
        switch ($response['status']) {
            case 400:
                $result = 'valid';
                break;
            case 401:
                $result = 'invalid_key';
                break;
            case 403:
                $result = 'suspended';
                break;
            default:
                $result = 'unreachable';
        }

        return ['result' => $result, 'status' => $response['status'], 'error' => $response['error']];
    }

    /**
     * "HTTP 400: Validation failed (amount: Expected number)", for logs and order notes.
     *
     * @param array{status: int, body: array<string, mixed>|null, error: string} $response
     */
    public static function describeError(array $response): string
    {
        $status = (int) $response['status'];
        $text = $status > 0 ? 'HTTP ' . $status : 'No answer';
        $error = (string) $response['error'];
        if ($error !== '') {
            $text .= ': ' . $error;
        }
        $body = $response['body'];
        if (is_array($body) && isset($body['issues']) && is_array($body['issues'])) {
            $parts = [];
            foreach ($body['issues'] as $field => $messages) {
                if (count($parts) >= 3) {
                    break;
                }
                $first = is_array($messages) ? reset($messages) : $messages;
                if (is_scalar($first)) {
                    $parts[] = self::clean((string) $field, 40) . ': ' . self::clean((string) $first, 120);
                }
            }
            if ($parts) {
                $text .= ' (' . implode('; ', $parts) . ')';
            }
        }
        if (is_array($body) && isset($body['code']) && is_string($body['code'])) {
            $text .= ' [' . self::clean($body['code'], 40) . ']';
        }

        return $text;
    }

    /**
     * @param array<string, string> $headers
     * @return array{status: int, body: array<string, mixed>|null, error: string}
     */
    private function request(string $method, string $url, ?string $body, array $headers, int $timeout): array
    {
        $curl = $this->curlFactory->create();
        $curl->setTimeout($timeout);
        $curl->setOption(CURLOPT_CONNECTTIMEOUT, min(self::CONNECT_TIMEOUT, $timeout));
        $curl->setOption(CURLOPT_FOLLOWLOCATION, false);
        $curl->setOption(CURLOPT_MAXREDIRS, 0);
        $curl->setOption(CURLOPT_PROTOCOLS, CURLPROTO_HTTP | CURLPROTO_HTTPS);
        $headers['User-Agent'] = 'Payvify-Magento/' . Config::MODULE_VERSION;
        // An empty Expect header stops curl from waiting for "100 Continue" on larger bodies,
        // which would also confuse the status line Magento's client reads.
        $headers['Expect'] = '';
        $curl->setHeaders($headers);

        try {
            if ($method === 'POST') {
                $curl->post($url, (string) $body);
            } else {
                $curl->get($url);
            }
        } catch (\Throwable $e) {
            return ['status' => 0, 'body' => null, 'error' => self::clean($e->getMessage(), 200)];
        }

        $status = (int) $curl->getStatus();
        $raw = (string) $curl->getBody();
        $decoded = strlen($raw) <= self::MAX_BODY_BYTES ? json_decode($raw, true) : null;
        $decoded = is_array($decoded) ? $decoded : null;
        $error = '';
        if ($decoded !== null && isset($decoded['error']) && is_string($decoded['error'])) {
            $error = self::clean($decoded['error'], 300);
        } elseif ($decoded === null && ($status < 200 || $status >= 300)) {
            $error = $raw === '' ? '' : 'The answer was not JSON.';
        }

        return ['status' => $status, 'body' => $decoded, 'error' => $error];
    }

    /**
     * One line of plain text, without control characters or anything that looks like a key.
     */
    private static function clean(string $text, int $max): string
    {
        $text = (string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $text);
        $text = (string) preg_replace('/pvf_live_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+/', '[hidden]', $text);
        $text = trim($text);

        return strlen($text) > $max ? substr($text, 0, $max) . '...' : $text;
    }
}
