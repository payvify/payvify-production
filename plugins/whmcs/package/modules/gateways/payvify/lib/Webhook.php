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
 * The webhook (modules/gateways/callback/payvify.php). Checks run in this
 * order, and nothing is read or written before the signature is verified:
 *
 *   405 not a POST              401 missing or wrong X-Payvify-Signature
 *   400 malformed JSON          400 timestamp missing or more than 15 minutes away
 *   400 the invoice_id is not the Payvify invoice this module made for order_id
 *
 * Then the report is applied (Payments::applyReport) and the answer is 200,
 * also when the payment was only noted for review: a retry would not change
 * anything. Only a failure to record the payment answers 500, so Payvify
 * retries. The handler makes no network call and answers in well under 8 seconds.
 */
final class Webhook
{
    const MAX_BODY_BYTES = 65536;

    /**
     * @param string $method
     * @param string $rawBody
     * @param mixed $signatureHeader X-Payvify-Signature, null when missing
     * @param Platform $platform
     * @param int $now
     * @param Payments|null $payments
     * @param callable|null $beforeRecording called with the 200 answer once a payment is
     *                                       claimed, before WHMCS records it (see Entry)
     *
     * @return array array('status' => int, 'body' => array)
     */
    public static function handle($method, $rawBody, $signatureHeader, Platform $platform, $now, ?Payments $payments = null, $beforeRecording = null)
    {
        $settings = $platform->settings();
        if (strtoupper((string) $method) !== 'POST') {
            return self::reply(405, array('error' => 'Use POST.'));
        }
        if (!$settings->active) {
            return self::reply(503, array('error' => 'The Payvify gateway is not active in WHMCS.'));
        }
        $rawBody = (string) $rawBody;
        if (strlen($rawBody) > self::MAX_BODY_BYTES) {
            return self::reply(413, array('error' => 'The request body is too large.'));
        }
        if (!$settings->hasValidWebhookSecret()) {
            $platform->debug('Webhook refused', 'The webhook secret is not set or not valid in the gateway settings.');

            return self::reply(401, array('error' => 'The webhook secret is not set in the Payvify gateway settings.'));
        }
        if (!Security::isValidSignature($rawBody, $signatureHeader, $settings->webhookSecret)) {
            $platform->debug('Webhook refused', $signatureHeader === null || $signatureHeader === ''
                ? 'The X-Payvify-Signature header is missing.'
                : 'The signature does not match. Check that the webhook secret is the one shown in Dashboard > Developers.');

            return self::reply(401, array('error' => 'Invalid signature.'));
        }

        // Signed by Payvify from here on.
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            return self::reply(400, array('error' => 'Malformed JSON.'));
        }
        if (!isset($payload['timestamp']) || Security::parseTimestamp($payload['timestamp']) === null) {
            return self::reply(400, array('error' => 'Missing or invalid timestamp.'));
        }
        if (!Security::isFresh($payload['timestamp'], $now)) {
            $platform->debug('Webhook refused', 'Stale timestamp ' . Settings::cleanText($payload['timestamp'], 40) . '. Check the server clock.');

            return self::reply(400, array('error' => 'Stale timestamp: more than 15 minutes from the time on this server.'));
        }
        $payvifyId = isset($payload['invoice_id']) && is_string($payload['invoice_id']) ? $payload['invoice_id'] : '';
        $orderId = isset($payload['order_id']) && is_scalar($payload['order_id']) ? trim((string) $payload['order_id']) : '';
        if (!Security::isValidInvoiceId($payvifyId) || $orderId === '' || strlen($orderId) > 18 || !ctype_digit($orderId)) {
            return self::reply(400, array('error' => 'Missing invoice_id or order_id.'));
        }
        $row = Store::tableExists() ? Store::findByPayvifyId($payvifyId) : null;
        if ($row === null || (int) $row['whmcs_invoice_id'] !== (int) $orderId) {
            $platform->debug('Webhook refused', 'Unknown invoice ' . $payvifyId . ' for WHMCS invoice ' . $orderId . '.');

            return self::reply(400, array('error' => 'Unknown invoice: invoice_id does not belong to this order_id.'));
        }
        $platform->checkCallbackInvoice((int) $row['whmcs_invoice_id']);

        $payments = $payments !== null ? $payments : new Payments($platform);
        if (is_callable($beforeRecording)) {
            $payments->onBeforeRecording(function () use ($beforeRecording) {
                call_user_func($beforeRecording, self::reply(200, array('ok' => true, 'result' => 'applied')));
            });
        }
        $result = $payments->applyReport($row, $payload, 'webhook', $now);
        if ($result['result'] === 'pending' || $result['result'] === 'confirming' || $result['result'] === 'ignored') {
            $platform->logGateway(array(
                'source' => 'webhook',
                'invoice' => (int) $row['whmcs_invoice_id'],
                'payvify_invoice_id' => $payvifyId,
                'status' => isset($payload['status']) && is_scalar($payload['status']) ? Settings::cleanText($payload['status'], 20) : '',
            ), $result['result'] === 'ignored' ? 'Ignored' : 'Waiting for payment');
        }
        if ($result['result'] === 'error') {
            return self::reply(500, array('error' => 'The payment could not be recorded. Payvify will try again.'));
        }

        return self::reply(200, array('ok' => true, 'result' => $result['result']));
    }

    /**
     * @param int $status
     * @param array $body
     *
     * @return array
     */
    private static function reply($status, array $body)
    {
        return array('status' => (int) $status, 'body' => $body);
    }
}
