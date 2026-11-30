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
 * Starts the Payvify payment of an order: reuses its open invoice, or creates
 * a new one, and returns the Payvify payment page to send the customer to.
 */
class PayvifyCheckout
{
    /** An open invoice is reused only when it has at least this long left. */
    const REUSE_MARGIN_SECONDS = 120;

    /** @var object provides webhookUrl(), returnUrl(Order), shopName(), storeUrl(), platformVersion(), pluginVersion() */
    private $urls;
    /** @var string */
    private $coins;
    /** @var string */
    private $apiBase;
    /** @var PayvifyOrderStore */
    private $store;
    /** @var PayvifyShop */
    private $shop;
    /** @var PayvifyApiClient */
    private $client;
    /** @var PayvifyPaymentProcessor */
    private $processor;
    /** @var PayvifyLogger */
    private $logger;
    /** @var callable|null */
    private $clock;

    /**
     * @param object $urls
     * @param string $coins PayvifyRails::CUSTOMER_CHOICE or a "network:COIN" pair
     * @param string $apiBase
     * @param PayvifyOrderStore $store
     * @param PayvifyShop $shop
     * @param PayvifyApiClient $client
     * @param PayvifyPaymentProcessor $processor
     * @param PayvifyLogger $logger
     * @param callable|null $clock
     */
    public function __construct($urls, $coins, $apiBase, $store, $shop, $client, $processor, $logger, $clock = null)
    {
        $this->urls = $urls;
        $this->coins = (string) $coins;
        $this->apiBase = (string) $apiBase;
        $this->store = $store;
        $this->shop = $shop;
        $this->client = $client;
        $this->processor = $processor;
        $this->logger = $logger;
        $this->clock = $clock;
    }

    /**
     * @param int $idOrder
     *
     * @return array array('ok' => true, 'url' => payment page, 'reused' => bool, 'invoice_id' => string)
     *               or array('ok' => false, 'error' => not_found | paid | review | not_awaiting | currency | api | db)
     */
    public function startForOrder($idOrder)
    {
        $lockName = 'order_' . (int) $idOrder;
        $locked = $this->store->lock($lockName, 15);
        try {
            return $this->start((int) $idOrder);
        } finally {
            if ($locked) {
                $this->store->unlock($lockName);
            }
        }
    }

    /**
     * @param array $row
     *
     * @return bool the invoice can still be paid and the customer can be sent back to it
     */
    public function isReusable(array $row)
    {
        if (empty($row['payment_url'])) {
            return false;
        }
        if ($row['status'] === PayvifyOrderStore::STATUS_CONFIRMING) {
            // A transaction was seen: never offer a second invoice while it confirms.
            return true;
        }
        if ($row['status'] !== PayvifyOrderStore::STATUS_PENDING || empty($row['expires_at'])) {
            return false;
        }
        $expires = strtotime($row['expires_at'] . ' UTC');

        return $expires !== false && $expires - $this->now() > self::REUSE_MARGIN_SECONDS;
    }

    /**
     * @param int $idOrder
     *
     * @return array
     */
    private function start($idOrder)
    {
        $order = $this->shop->loadOrder($idOrder);
        if ($order === null) {
            return self::fail('not_found');
        }
        if ($this->shop->isPaid($order)) {
            return self::fail('paid');
        }
        if (!$this->shop->isAwaiting($order)) {
            return self::fail('not_awaiting');
        }

        $latest = $this->store->latestForOrder($idOrder);
        $replaces = '';
        if ($latest !== null) {
            if (in_array($latest['status'], array(PayvifyOrderStore::STATUS_PAID, PayvifyOrderStore::STATUS_REVIEW), true)) {
                return self::fail('review');
            }
            if ($this->isReusable($latest)) {
                return array('ok' => true, 'url' => $latest['payment_url'], 'reused' => true, 'invoice_id' => $latest['invoice_id']);
            }
            // The last invoice looks expired here. Ask Payvify first: a payment sent at the last
            // moment may be confirming, and the customer must not be asked to pay twice.
            $result = $this->processor->checkInvoice($latest, 8);
            if ($result === 'paid' || $result === 'already_paid') {
                return self::fail('paid');
            }
            if (in_array($result, array('amount_mismatch', 'order_not_awaiting', 'needs_review'), true)) {
                return self::fail('review');
            }
            $fresh = $this->store->findByInvoiceId($latest['invoice_id']);
            if ($fresh !== null && $this->isReusable($fresh)) {
                return array('ok' => true, 'url' => $fresh['payment_url'], 'reused' => true, 'invoice_id' => $fresh['invoice_id']);
            }
            // A new invoice replaces this one (expired, about to expire or for another
            // total). Naming it makes the request differ from the one that created it,
            // so Payvify does not hand the old invoice back.
            $replaces = (string) $latest['invoice_id'];
        }

        $orders = $this->shop->ordersForPayment($order);
        $total = $this->shop->orderTotal($orders);
        $iso = $this->shop->currencyIso($order);
        $rate = PayvifyAmount::isNativeCurrency($iso) ? 1.0 : $this->shop->usdRate((int) $order->id_currency, (int) $order->id_shop);
        $amount = PayvifyAmount::invoiceAmount($total, $iso, $rate);
        if ($amount === null) {
            $this->logger->warning(
                'Order ' . (int) $order->id . ' is in ' . ($iso !== '' ? $iso : 'an unknown currency') . ', which has no USD exchange rate in this shop, so no Payvify invoice was created.',
                'Order',
                (int) $order->id
            );

            return self::fail('currency');
        }

        $payload = $this->payload($order, $amount, $iso, $total);
        if ($replaces !== '') {
            $payload['metadata']['replaces_invoice'] = $replaces;
        }
        $response = $this->client->createInvoice($payload);
        $body = is_array($response['body']) ? $response['body'] : array();
        $invoiceId = isset($body['invoice_id']) ? $body['invoice_id'] : null;
        $paymentUrl = isset($body['payment_url']) ? $body['payment_url'] : null;
        // 201: a new invoice. 200: Payvify handed back the invoice it already holds
        // open for this exact request (a repeated or concurrent request).
        if (!in_array((int) $response['status'], array(200, 201), true) || !PayvifyApiClient::isInvoiceId($invoiceId) || !$this->isSafePaymentUrl($paymentUrl)) {
            $this->logger->error(
                'Could not create the Payvify invoice for order ' . (int) $order->id . ' (' . $order->reference . '): ' . PayvifyApiClient::describeError($response),
                'Order',
                (int) $order->id
            );

            return self::fail('api');
        }
        $mismatch = self::answerMismatch($body, $payload);
        if ($mismatch !== '') {
            $this->logger->error(
                'Payvify answered with invoice ' . $invoiceId . ' for order ' . (int) $order->id . ' (' . $order->reference . '), but ' . $mismatch
                . '. It was not used. Each shop must use its own Payvify store and API key (Dashboard > Developers on payvify.io).',
                'Order',
                (int) $order->id
            );

            return self::fail('api');
        }

        $existing = $this->store->findByInvoiceId($invoiceId);
        if ($existing !== null && (int) $existing['id_order'] !== (int) $order->id) {
            $this->logger->error('Payvify returned invoice ' . $invoiceId . ', which belongs to order ' . (int) $existing['id_order'] . ', for order ' . (int) $order->id . '.', 'Order', (int) $order->id);

            return self::fail('api');
        }
        if ($existing === null) {
            $saved = $this->store->insertInvoice(array(
                'id_order' => (int) $order->id,
                'id_cart' => (int) $order->id_cart,
                'id_shop' => (int) $order->id_shop,
                'order_reference' => (string) $order->reference,
                'invoice_id' => $invoiceId,
                'payment_url' => $paymentUrl,
                'expires_at' => isset($body['expires_at']) ? PayvifyPaymentProcessor::utcFromIso($body['expires_at']) : null,
                'amount' => $amount['amount'],
                'amount_currency' => $amount['amount_currency'],
                'order_currency' => $iso,
                'order_total' => $total,
                'rate' => $amount['rate'],
                'status' => PayvifyOrderStore::STATUS_PENDING,
            ));
            if (!$saved) {
                $this->logger->error('Invoice ' . $invoiceId . ' for order ' . (int) $order->id . ' could not be saved in the database.', 'Order', (int) $order->id);

                return self::fail('db');
            }
            $text = 'Payvify invoice ' . $invoiceId . ((int) $response['status'] === 201 ? ' created for ' : ' (already open for this order, used again) for ')
                . PayvifyAmount::format($amount['amount']) . ' ' . $amount['amount_currency'];
            if ($amount['converted']) {
                $text .= ' (converted from ' . PayvifyAmount::format($total) . ' ' . $iso . ' at ' . self::formatRate($amount['rate']) . ' USD per ' . $iso . ')';
            }
            $this->store->addNote((int) $order->id, $invoiceId, 'info', $text . '.');
        }
        $this->logger->debug('Invoice ' . $invoiceId . ' ready for order ' . (int) $order->id . '.', 'Order', (int) $order->id);

        return array('ok' => true, 'url' => $paymentUrl, 'reused' => $existing !== null, 'invoice_id' => $invoiceId);
    }

    /**
     * The request body of POST /api/v1/invoices.
     *
     * @param Order $order
     * @param array $amount from PayvifyAmount::invoiceAmount()
     * @param string $iso order currency
     * @param float $total order total in the order currency
     *
     * @return array
     */
    public function payload($order, array $amount, $iso, $total)
    {
        $description = 'Order #' . $order->reference . ' at ' . $this->urls->shopName();
        $payload = array(
            'amount' => $amount['amount'],
            'amount_currency' => $amount['amount_currency'],
            'order_id' => (string) (int) $order->id,
            'description' => self::truncate($description, 240),
            'callback_url' => $this->urls->webhookUrl(),
            'success_url' => $this->urls->returnUrl($order),
            'metadata' => array(
                'platform' => 'prestashop',
                'platform_version' => (string) $this->urls->platformVersion(),
                'plugin_version' => (string) $this->urls->pluginVersion(),
                'order_ref' => (string) $order->reference,
                'store_url' => (string) $this->urls->storeUrl(),
            ),
        );
        if (!empty($amount['converted'])) {
            $payload['metadata']['order_currency'] = (string) $iso;
            $payload['metadata']['order_total'] = PayvifyAmount::format($total);
            $payload['metadata']['exchange_rate'] = self::formatRate($amount['rate']);
        }
        $pair = PayvifyRails::parse($this->coins);
        if ($pair !== null) {
            $payload['network'] = $pair['network'];
            $payload['currency'] = $pair['currency'];
        }

        return $payload;
    }

    /**
     * Checks that the invoice in an answer to POST /api/v1/invoices (201 for a new
     * invoice, 200 when Payvify hands back the open invoice of a repeated request)
     * belongs to the order and the shop the request was for: the same order_id,
     * and the same store_url, order_ref and platform when the answer carries
     * metadata. Two shops that share one API key send the same order ids, so an
     * invoice of the other shop must never be bound to an order.
     *
     * @param array $body decoded answer
     * @param array $payload the request that was sent
     *
     * @return string '' when the invoice belongs to the order, otherwise why it does not
     */
    public static function answerMismatch(array $body, array $payload)
    {
        $sent = isset($payload['order_id']) ? (string) $payload['order_id'] : '';
        $got = isset($body['order_id']) && is_scalar($body['order_id']) && !is_bool($body['order_id']) ? (string) $body['order_id'] : '';
        if ($sent === '' || $got !== $sent) {
            return $got === '' ? 'the answer names no order' : 'it is the invoice of order ' . substr($got, 0, 128) . ', not ' . $sent;
        }
        if (isset($body['metadata'], $payload['metadata']) && is_array($body['metadata']) && is_array($payload['metadata'])) {
            foreach (array('store_url', 'order_ref', 'platform') as $key) {
                if (!isset($body['metadata'][$key], $payload['metadata'][$key]) || !is_scalar($body['metadata'][$key])) {
                    continue;
                }
                if ((string) $body['metadata'][$key] !== (string) $payload['metadata'][$key]) {
                    return 'its ' . $key . ' is ' . substr((string) $body['metadata'][$key], 0, 200) . ', not ' . substr((string) $payload['metadata'][$key], 0, 200);
                }
            }
        }

        return '';
    }

    /**
     * The payment page must be an absolute https URL (http only while testing against a local API).
     *
     * @param mixed $url
     *
     * @return bool
     */
    public function isSafePaymentUrl($url)
    {
        if (!is_string($url) || $url === '' || strlen($url) > 500) {
            return false;
        }
        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            return false;
        }
        $scheme = strtolower($parts['scheme']);
        if ($scheme === 'https') {
            return true;
        }
        $baseHost = parse_url($this->apiBase, PHP_URL_HOST);

        return $scheme === 'http'
            && strpos($this->apiBase, 'http://') === 0
            && PayvifySettings::isLocalTestHost((string) $baseHost)
            && strtolower($parts['host']) === strtolower((string) $baseHost);
    }

    /**
     * @return int
     */
    private function now()
    {
        return $this->clock !== null ? (int) call_user_func($this->clock) : time();
    }

    /**
     * @param string $text
     * @param int $max
     *
     * @return string
     */
    private static function truncate($text, $max)
    {
        if (function_exists('mb_substr')) {
            return mb_substr($text, 0, $max, 'UTF-8');
        }

        return substr($text, 0, $max);
    }

    /**
     * @param float $rate
     *
     * @return string up to 10 decimals, no trailing zeros
     */
    private static function formatRate($rate)
    {
        $text = rtrim(rtrim(number_format((float) $rate, 10, '.', ''), '0'), '.');

        return $text === '' ? '0' : $text;
    }

    /**
     * @param string $error
     *
     * @return array
     */
    private static function fail($error)
    {
        return array('ok' => false, 'error' => $error);
    }
}
