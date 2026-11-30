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

use Magento\Directory\Model\CurrencyFactory;
use Magento\Framework\DataObject;
use Magento\Sales\Model\Order;

/**
 * Feeds order and cart totals, and Magento's own exchange rates, to InvoiceAmount.
 */
class AmountResolver
{
    /** @var CurrencyFactory */
    private $currencyFactory;

    /** @var InvoiceAmount */
    private $invoiceAmount;

    /** @var array<string, float|null> */
    private $rateCache = [];

    public function __construct(CurrencyFactory $currencyFactory, InvoiceAmount $invoiceAmount)
    {
        $this->currencyFactory = $currencyFactory;
        $this->invoiceAmount = $invoiceAmount;
    }

    /**
     * @return array{amount: float, amount_currency: string, source: string, rate: float}|null
     */
    public function forOrder(Order $order): ?array
    {
        $totals = $this->orderTotals($order);

        return $this->invoiceAmount->resolve($totals, $this->ratesFor($totals));
    }

    /**
     * For a cart (quote) at checkout, to decide whether Payvify can be offered.
     *
     * @return array{amount: float, amount_currency: string, source: string, rate: float}|null
     */
    public function forQuote(DataObject $quote): ?array
    {
        $totals = [
            'order_currency' => (string) $quote->getData('quote_currency_code'),
            'grand_total' => $quote->getData('grand_total'),
            'base_currency' => (string) $quote->getData('base_currency_code'),
            'base_grand_total' => $quote->getData('base_grand_total'),
        ];

        return $this->invoiceAmount->resolve($totals, $this->ratesFor($totals));
    }

    /**
     * The order total in the currency of one of its invoices, converted exactly as when the
     * invoice was created.
     *
     * @param array<string, mixed> $record an invoice record (see InvoiceRecords)
     */
    public function expectedForOrder(Order $order, array $record): ?float
    {
        return $this->invoiceAmount->expected(
            $this->orderTotals($order),
            (string) ($record['source'] ?? ''),
            (string) ($record['amount_currency'] ?? ''),
            $record['rate'] ?? null
        );
    }

    /**
     * True when an order placed in this base currency can be sent to Payvify whatever display
     * currency the customer picks: the base currency is USD or EUR, or Magento has a rate from
     * it to USD or EUR.
     */
    public function canHandleBaseCurrency(string $baseCurrency): bool
    {
        $baseCurrency = strtoupper(trim($baseCurrency));
        if ($this->invoiceAmount->isNativeCurrency($baseCurrency)) {
            return true;
        }

        return $this->rate($baseCurrency, 'USD') !== null || $this->rate($baseCurrency, 'EUR') !== null;
    }

    /**
     * @return array{order_currency: string, grand_total: mixed, base_currency: string, base_grand_total: mixed}
     */
    public function orderTotals(Order $order): array
    {
        return [
            'order_currency' => (string) $order->getOrderCurrencyCode(),
            'grand_total' => $order->getGrandTotal(),
            'base_currency' => (string) $order->getBaseCurrencyCode(),
            'base_grand_total' => $order->getBaseGrandTotal(),
        ];
    }

    /**
     * Magento's rate from one currency to another (Stores > Currency Rates), trying the
     * reverse rate when only that one is stored.
     */
    public function rate(string $from, string $to): ?float
    {
        $from = strtoupper(trim($from));
        $to = strtoupper(trim($to));
        if ($from === '' || $to === '') {
            return null;
        }
        if ($from === $to) {
            return 1.0;
        }
        $cacheKey = $from . '>' . $to;
        if (array_key_exists($cacheKey, $this->rateCache)) {
            return $this->rateCache[$cacheKey];
        }
        $rate = $this->storedRate($from, $to);
        if ($rate === null) {
            $reverse = $this->storedRate($to, $from);
            $rate = $reverse !== null ? 1 / $reverse : null;
        }
        $this->rateCache[$cacheKey] = $rate;

        return $rate;
    }

    /**
     * @param array{order_currency: string, base_currency: string} $totals
     * @return array<string, float|null>
     */
    private function ratesFor(array $totals): array
    {
        if ($this->invoiceAmount->isNativeCurrency($totals['order_currency'])
            || $this->invoiceAmount->isNativeCurrency($totals['base_currency'])
        ) {
            return [];
        }

        return [
            'USD' => $this->rate($totals['base_currency'], 'USD'),
            'EUR' => $this->rate($totals['base_currency'], 'EUR'),
        ];
    }

    private function storedRate(string $from, string $to): ?float
    {
        try {
            $currency = $this->currencyFactory->create()->load($from);
            $value = $currency->getRate($to);
        } catch (\Throwable $e) {
            return null;
        }

        return $this->invoiceAmount->positiveRate($value);
    }
}
