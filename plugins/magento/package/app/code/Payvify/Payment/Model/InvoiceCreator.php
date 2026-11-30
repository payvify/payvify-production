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

use Magento\Framework\App\ProductMetadataInterface;
use Magento\Framework\Exception\LocalizedException;
use Magento\Sales\Model\Order;
use Magento\Sales\Model\ResourceModel\Order as OrderResource;
use Payvify\Payment\Model\Api\Client;

/**
 * Creates the Payvify invoice for an order, or hands back the one that is still open.
 *
 * Called when the customer is sent to pay (right after placing the order, or
 * when they start the payment again). An order whose latest invoice is still
 * pending or confirming and not past its expiry never gets a second one.
 */
class InvoiceCreator
{
    /** Shown to the customer whenever the payment cannot start. */
    public const CUSTOMER_ERROR = 'We could not start the crypto payment. Please try again or choose another payment method.';

    /** @var Config */
    private $config;

    /** @var SettingsValidator */
    private $settings;

    /** @var Client */
    private $client;

    /** @var AmountResolver */
    private $amounts;

    /** @var InvoiceAmount */
    private $invoiceAmount;

    /** @var Rails */
    private $rails;

    /** @var WebhookValidator */
    private $validator;

    /** @var InvoiceRecords */
    private $records;

    /** @var OrderLock */
    private $orderLock;

    /** @var OrderResource */
    private $orderResource;

    /** @var OrderToken */
    private $tokens;

    /** @var ProductMetadataInterface */
    private $productMetadata;

    /** @var Logger */
    private $logger;

    public function __construct(
        Config $config,
        SettingsValidator $settings,
        Client $client,
        AmountResolver $amounts,
        InvoiceAmount $invoiceAmount,
        Rails $rails,
        WebhookValidator $validator,
        InvoiceRecords $records,
        OrderLock $orderLock,
        OrderResource $orderResource,
        OrderToken $tokens,
        ProductMetadataInterface $productMetadata,
        Logger $logger
    ) {
        $this->config = $config;
        $this->settings = $settings;
        $this->client = $client;
        $this->amounts = $amounts;
        $this->invoiceAmount = $invoiceAmount;
        $this->rails = $rails;
        $this->validator = $validator;
        $this->records = $records;
        $this->orderLock = $orderLock;
        $this->orderResource = $orderResource;
        $this->tokens = $tokens;
        $this->productMetadata = $productMetadata;
        $this->logger = $logger;
    }

    /**
     * True when the order has no Payvify invoice yet.
     */
    public function hasNoInvoice(Order $order): bool
    {
        $payment = $order->getPayment();

        return $payment === null || $this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY)) === [];
    }

    /**
     * True when the order's latest invoice is still pending here but expired or
     * about to expire, so starting the payment again would replace it: Payvify
     * should be asked first, because a payment sent at the last moment may be
     * confirming or paid.
     */
    public function needsStatusCheck(Order $order): bool
    {
        $payment = $order->getPayment();
        if ($payment === null) {
            return false;
        }
        $latest = $this->records->latest($this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY)));

        return $latest !== null
            && ($latest['status'] ?? '') === InvoiceRecords::STATUS_PENDING
            && (int) ($latest['expires_at'] ?? 0) - InvoiceRecords::REUSE_MARGIN_SECONDS <= time();
    }

    /**
     * The Payvify payment page for the order: the open invoice's, or a new invoice's.
     *
     * One request per order at a time (a reload or a second tab waits for the
     * first, then reuses the invoice it stored).
     *
     * @throws LocalizedException with a message for the customer when it cannot be done;
     *         the technical reason is logged and added to the order history for the merchant
     */
    public function paymentUrlFor(Order $order): string
    {
        $orderId = (int) $order->getEntityId();
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            throw new LocalizedException(__(self::CUSTOMER_ERROR));
        }

        return $this->orderLock->runExclusive($orderId, function () use ($orderId): string {
            return $this->paymentUrlLocked($this->orderLock->load($orderId));
        });
    }

    /**
     * paymentUrlFor() with the order read again under the named lock.
     *
     * @throws LocalizedException
     */
    private function paymentUrlLocked(Order $order): string
    {
        $orderId = (int) $order->getEntityId();
        $storeId = (int) $order->getStoreId();
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            throw new LocalizedException(__(self::CUSTOMER_ERROR));
        }
        $records = $this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY));

        // Reused only with enough time left to pay; a confirming invoice always.
        $open = $this->records->openRecord($records, time(), InvoiceRecords::REUSE_MARGIN_SECONDS);
        if ($open !== null) {
            $this->logger->debug('Order #' . $order->getIncrementId() . ': reusing open invoice ' . $open['id'] . '.', [], $storeId);

            return (string) $open['payment_url'];
        }

        if (!$this->config->isReady($storeId)) {
            $this->fail($orderId, 'Payvify is not set up for this store view: check the API key, the webhook secret and the Payvify URL.');
        }
        $amount = $this->amounts->forOrder($order);
        if ($amount === null) {
            $this->fail(
                $orderId,
                'The order total cannot be sent to Payvify: Payvify takes USD or EUR, and Magento has no exchange rate from '
                . (string) $order->getBaseCurrencyCode() . ' to USD or EUR (Stores > Currency Rates), or the total is below 0.10.'
            );
        }

        $base = $this->config->getApiBase($storeId);
        $payload = $this->buildPayload($order, $amount);
        $latest = $this->records->latest($records);
        if ($latest !== null) {
            // A new invoice replaces this one (expired, about to expire or not usable).
            // Naming it makes the request differ from the one that created it, so
            // Payvify does not hand the old invoice back.
            $payload['metadata']['replaces_invoice'] = (string) $latest['id'];
        }
        $response = $this->client->createInvoice($base, $this->config->getApiKey($storeId), $payload);
        $body = $response['body'];
        // 201: a new invoice. 200: Payvify handed back the invoice it already holds
        // open for exactly this request (a repeated or concurrent request).
        if (!in_array($response['status'], [200, 201], true) || !is_array($body)) {
            $this->fail($orderId, 'Payvify did not create the invoice: ' . Client::describeError($response) . '.');
        }
        $invoiceId = $body['invoice_id'] ?? null;
        $paymentUrl = $body['payment_url'] ?? null;
        if (!$this->records->isInvoiceId($invoiceId) || !$this->settings->isAllowedPaymentUrl($paymentUrl, $base)) {
            $this->fail($orderId, 'Payvify answered without a usable invoice id or payment page address.');
        }
        $mismatch = $this->records->answerMismatch($body, $payload);
        if ($mismatch !== '') {
            $this->fail(
                $orderId,
                'Payvify answered with invoice ' . (string) $invoiceId . ', but ' . $mismatch
                . '. It was not used. Each shop must use its own Payvify store and API key (Dashboard > Developers on payvify.io).'
            );
        }
        $invoiceId = (string) $invoiceId;
        $created = $response['status'] === 201;
        $expiresAt = $this->validator->parseTimestamp($body['expires_at'] ?? null) ?? (time() + 1800);

        if (!$created && isset($records[$invoiceId])) {
            // An invoice this order already has came back: nothing was created. Payvify
            // holds it open, so it is pending with Payvify's expiry; no comment.
            $this->orderLock->run($orderId, function (Order $fresh) use ($invoiceId, $expiresAt): void {
                $freshPayment = $fresh->getPayment();
                if ($freshPayment === null) {
                    return;
                }
                $current = $this->records->decode($freshPayment->getAdditionalInformation(InvoiceRecords::INFO_KEY));
                $known = $this->records->get($current, $invoiceId);
                if ($known === null || !in_array($known['status'] ?? '', [InvoiceRecords::STATUS_PENDING, InvoiceRecords::STATUS_EXPIRED], true)) {
                    return;
                }
                $current = $this->records->put($current, $invoiceId, ['status' => InvoiceRecords::STATUS_PENDING, 'expires_at' => $expiresAt]);
                $freshPayment->setAdditionalInformation(InvoiceRecords::INFO_KEY, $this->records->encode($current));
                $this->orderResource->save($fresh);
            });
            $this->logger->debug('Order #' . $order->getIncrementId() . ': Payvify handed back invoice ' . $invoiceId . ', which the order already has.', [], $storeId);

            return (string) $paymentUrl;
        }

        $record = [
            'payment_url' => (string) $paymentUrl,
            'expires_at' => $expiresAt,
            'created_at' => time(),
            'amount' => $this->invoiceAmount->format($amount['amount']),
            'amount_currency' => $amount['amount_currency'],
            'source' => $amount['source'],
            'rate' => $this->formatRate($amount['rate']),
            'status' => InvoiceRecords::STATUS_PENDING,
            'api_base' => $base,
        ];
        $comment = $this->creationComment($invoiceId, $amount, $order, $payload, $created);

        $this->orderLock->run($orderId, function (Order $fresh) use ($invoiceId, $record, $comment): void {
            $freshPayment = $fresh->getPayment();
            if ($freshPayment === null) {
                return;
            }
            $records = $this->records->put(
                $this->records->decode($freshPayment->getAdditionalInformation(InvoiceRecords::INFO_KEY)),
                $invoiceId,
                $record
            );
            $freshPayment->setAdditionalInformation(InvoiceRecords::INFO_KEY, $this->records->encode($records));
            $freshPayment->setAdditionalInformation('payvify_invoice_id', $invoiceId);
            $freshPayment->setAdditionalInformation('payvify_status', InvoiceRecords::STATUS_PENDING);
            $fresh->addCommentToStatusHistory($comment, false, false);
            $this->orderResource->save($fresh);
        });
        $this->logger->debug('Order #' . $order->getIncrementId() . ': ' . ($created ? 'created invoice ' : 'stored invoice (already open at Payvify) ') . $invoiceId . '.', [
            'amount' => $record['amount'],
            'amount_currency' => $record['amount_currency'],
            'source' => $record['source'],
        ], $storeId);

        return (string) $paymentUrl;
    }

    /**
     * The JSON body of POST /api/v1/invoices.
     *
     * @param array{amount: float, amount_currency: string, source: string, rate: float} $amount
     * @return array<string, mixed>
     */
    public function buildPayload(Order $order, array $amount): array
    {
        $storeId = (int) $order->getStoreId();
        $incrementId = (string) $order->getIncrementId();
        $storeName = '';
        try {
            $storeName = trim((string) $order->getStore()->getFrontendName());
        } catch (\Throwable $e) {
            $storeName = '';
        }
        $description = 'Order #' . $incrementId . ($storeName !== '' ? ' at ' . $storeName : '');
        $description = function_exists('mb_substr') ? mb_substr($description, 0, 240, 'UTF-8') : substr($description, 0, 240);

        $query = ['order' => $incrementId];
        $token = $this->tokens->create($order);
        if ($token !== '') {
            $query['token'] = $token;
        }

        $payload = [
            'amount' => $amount['amount'],
            'amount_currency' => $amount['amount_currency'],
            'order_id' => $incrementId,
            'description' => $description,
            'callback_url' => $this->config->getWebhookUrl($storeId),
            'success_url' => $this->config->getReturnUrl($storeId, $query),
            'metadata' => [
                'platform' => 'magento',
                'platform_version' => (string) $this->productMetadata->getVersion(),
                'plugin_version' => Config::MODULE_VERSION,
                'order_ref' => $incrementId,
                'store_url' => $this->config->getStoreBaseUrl($storeId),
            ],
        ];
        $pair = $this->rails->parse($this->config->getCoins($storeId));
        if ($pair !== null) {
            $payload['network'] = $pair['network'];
            $payload['currency'] = $pair['currency'];
        }

        return $payload;
    }

    /**
     * Records the reason for the merchant, then stops with the customer message.
     *
     * @throws LocalizedException always
     */
    private function fail(int $orderId, string $reason): never
    {
        $this->logger->error('Payvify payment could not start for order id ' . $orderId . ': ' . $reason);
        try {
            $this->orderLock->run($orderId, function (Order $fresh) use ($reason): void {
                $fresh->addCommentToStatusHistory('Payvify payment could not start. ' . $reason, false, false);
                $this->orderResource->save($fresh);
            });
        } catch (\Throwable $e) {
            $this->logger->warning('Could not add the Payvify note to order id ' . $orderId . ': ' . $e->getMessage());
        }

        throw new LocalizedException(__(self::CUSTOMER_ERROR));
    }

    /**
     * @param array{amount: float, amount_currency: string, source: string, rate: float} $amount
     * @param array<string, mixed> $payload
     */
    private function creationComment(string $invoiceId, array $amount, Order $order, array $payload, bool $created = true): string
    {
        $text = 'Payvify invoice ' . $invoiceId . ($created ? ' created for ' : ' (already open for this order, used again) for ')
            . $this->invoiceAmount->format($amount['amount']) . ' ' . $amount['amount_currency'];
        if ($amount['source'] === InvoiceAmount::SOURCE_CONVERTED) {
            $text .= ' (converted from ' . $this->invoiceAmount->format($order->getBaseGrandTotal()) . ' '
                . (string) $order->getBaseCurrencyCode() . ' at the Magento rate ' . $this->formatRate($amount['rate']) . ')';
        } elseif ($amount['source'] === InvoiceAmount::SOURCE_BASE) {
            $text .= ' (the base currency total; the customer saw ' . $this->invoiceAmount->format($order->getGrandTotal())
                . ' ' . (string) $order->getOrderCurrencyCode() . ')';
        }
        $coins = isset($payload['network'], $payload['currency'])
            ? $this->rails->label($payload['network'] . ':' . $payload['currency'])
            : 'the customer chooses the coin';

        return $text . '; ' . $coins . '. The customer was sent to the Payvify payment page.';
    }

    private function formatRate(float $rate): string
    {
        return rtrim(rtrim(number_format($rate, 10, '.', ''), '0'), '.');
    }
}
