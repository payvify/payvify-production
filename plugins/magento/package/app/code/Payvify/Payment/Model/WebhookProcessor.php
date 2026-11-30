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

use Magento\Store\Model\StoreManagerInterface;

/**
 * Handles one webhook request: POST /payvify/webhook with the raw JSON body.
 *
 * The signature is checked first, against the webhook secrets saved in the
 * module settings, before the body is even decoded; only then the JSON, the
 * timestamp window and the order are looked at. Each store view can have its
 * own Payvify store and secret, so the order found must belong to a store view
 * whose secret produced the signature.
 */
class WebhookProcessor
{
    /** @var Config */
    private $config;

    /** @var WebhookValidator */
    private $validator;

    /** @var OrderFinder */
    private $finder;

    /** @var OrderLock */
    private $orderLock;

    /** @var InvoiceRecords */
    private $records;

    /** @var PaymentUpdater */
    private $updater;

    /** @var StoreManagerInterface */
    private $storeManager;

    /** @var Logger */
    private $logger;

    public function __construct(
        Config $config,
        WebhookValidator $validator,
        OrderFinder $finder,
        OrderLock $orderLock,
        InvoiceRecords $records,
        PaymentUpdater $updater,
        StoreManagerInterface $storeManager,
        Logger $logger
    ) {
        $this->config = $config;
        $this->validator = $validator;
        $this->finder = $finder;
        $this->orderLock = $orderLock;
        $this->records = $records;
        $this->updater = $updater;
        $this->storeManager = $storeManager;
        $this->logger = $logger;
    }

    /**
     * @param mixed $signatureHeader value of X-Payvify-Signature (false or null when missing)
     * @return array{0: int, 1: array<string, mixed>} HTTP status and JSON body
     */
    public function handle(string $rawBody, $signatureHeader): array
    {
        $currentStoreId = null;
        try {
            $currentStoreId = (int) $this->storeManager->getStore()->getId();
        } catch (\Throwable $e) {
            $currentStoreId = null;
        }

        // 1. Signature, before anything else.
        $secrets = $this->config->getWebhookSecrets($currentStoreId);
        if ($secrets === []) {
            $this->logger->warning('Webhook refused (HTTP 401): no webhook secret is saved in the Payvify settings.');

            return [401, ['error' => 'The webhook secret is not set in the Payvify settings.']];
        }
        $signedFor = [];
        foreach ($secrets as $secret => $storeIds) {
            if ($this->validator->isValidSignature($rawBody, $signatureHeader, (string) $secret)) {
                foreach ($storeIds as $storeId) {
                    $signedFor[$storeId] = true;
                }
            }
        }
        if ($signedFor === []) {
            $this->logger->warning('Webhook refused (HTTP 401): ' . (is_string($signatureHeader) && $signatureHeader !== '' ? 'the signature does not match the webhook secret.' : 'the X-Payvify-Signature header is missing.'));

            return [401, ['error' => 'Invalid signature.']];
        }

        // 2. JSON, timestamp window, required fields.
        $parsed = $this->validator->parsePayload($rawBody, time());
        if (!$parsed['ok']) {
            $this->logger->warning('Webhook refused (HTTP ' . $parsed['status'] . '): ' . $parsed['error']);

            return [$parsed['status'], ['error' => $parsed['error']]];
        }
        $payload = $parsed['payload'];
        $invoiceId = (string) $payload['invoice_id'];
        $orderRef = trim((string) $payload['order_id']);

        // 3. The order, and the invoice stored on it.
        $candidates = $this->finder->findByIncrementId($orderRef);
        if ($candidates === []) {
            $this->logger->warning('Webhook for invoice ' . $invoiceId . ': no Payvify order #' . $orderRef . ' on this store.');

            return [404, ['error' => 'Order not found.']];
        }
        $chosen = null;
        $otherStore = false;
        foreach ($candidates as $candidate) {
            try {
                $order = $this->orderLock->load($candidate['entity_id']);
            } catch (\Throwable $e) {
                continue;
            }
            $payment = $order->getPayment();
            if ($payment === null) {
                continue;
            }
            $records = $this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY));
            if ($this->records->get($records, $invoiceId) === null) {
                continue;
            }
            if (!isset($signedFor[$candidate['store_id']])) {
                $otherStore = true;
                continue;
            }
            $chosen = $candidate;
            break;
        }
        if ($chosen === null) {
            if ($otherStore) {
                $this->logger->warning('Webhook for order #' . $orderRef . ' refused (HTTP 401): it was signed with the secret of another store view.');

                return [401, ['error' => 'Invalid signature for the store view of this order.']];
            }
            $this->logger->warning('Webhook for order #' . $orderRef . ' refused (HTTP 400): ' . $invoiceId . ' is not an invoice this store created for that order.');

            return [400, ['error' => 'invoice_id does not match the invoice stored for this order.']];
        }

        // 4. Apply the status.
        $outcome = $this->updater->apply($chosen['entity_id'], $payload, 'webhook');
        $body = ['result' => $outcome['result']];
        if ($outcome['error'] !== '') {
            $body['error'] = $outcome['error'];
        }

        return [$outcome['http'], $body];
    }
}
