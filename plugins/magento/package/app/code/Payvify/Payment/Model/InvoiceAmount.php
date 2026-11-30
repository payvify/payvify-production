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
 * Which amount and currency a Payvify invoice is created in. Pure PHP.
 *
 * Payvify takes amounts in USD or EUR only. In the order of preference:
 *  1. the order (display) currency is USD or EUR: the order grand total, as it is;
 *  2. the base currency is USD or EUR: the base grand total, as Magento computed it;
 *  3. otherwise the base grand total is converted with Magento's own exchange rate
 *     (Stores > Currency Rates) to USD, or to EUR when there is no USD rate.
 * When none applies the payment method is hidden at checkout. The source and the
 * rate are stored with the invoice, so the paid amount is later checked against
 * the order total converted exactly the same way.
 */
class InvoiceAmount
{
    public const SOURCE_ORDER = 'order';

    public const SOURCE_BASE = 'base';

    public const SOURCE_CONVERTED = 'converted';

    /** Payvify refuses invoices below 0.10 (the platform minimum is usually 0.50 USD). */
    public const MIN_AMOUNT = 0.1;

    public const MAX_AMOUNT = 10000000.0;

    /** Allowed difference between a reported amount and the order total, in cents. */
    public const TOLERANCE_CENTS = 1;

    /**
     * @param mixed $code
     */
    public function isNativeCurrency($code): bool
    {
        return is_string($code) && in_array(strtoupper(trim($code)), ['USD', 'EUR'], true);
    }

    /**
     * Rounds to cents, half away from zero. A tiny nudge absorbs binary noise, so
     * 10.005 (stored as 10.00499...) becomes 10.01 on every PHP version.
     *
     * @param mixed $value
     */
    public function roundMoney($value): float
    {
        return round($this->nudge($this->toFloat($value)), 2);
    }

    /**
     * @param mixed $value
     */
    public function toCents($value): int
    {
        return (int) round($this->nudge($this->toFloat($value)) * 100);
    }

    /**
     * "12.30" for 12.3.
     *
     * @param mixed $value
     */
    public function format($value): string
    {
        return number_format($this->roundMoney($value), 2, '.', '');
    }

    /**
     * True when the two amounts differ by at most one cent.
     *
     * @param mixed $a
     * @param mixed $b
     */
    public function matches($a, $b): bool
    {
        if (!is_numeric($a) || !is_numeric($b)) {
            return false;
        }

        return abs($this->toCents($a) - $this->toCents($b)) <= self::TOLERANCE_CENTS;
    }

    /**
     * Decides what to send to Payvify for an order or a cart.
     *
     * @param array{order_currency?: mixed, grand_total?: mixed, base_currency?: mixed, base_grand_total?: mixed} $totals
     * @param array<string, mixed> $ratesFromBase exchange rates from the base currency, e.g.
     *        ['USD' => 1.27, 'EUR' => 1.17]; only needed when neither currency is USD or EUR
     * @return array{amount: float, amount_currency: string, source: string, rate: float}|null null
     *         when Payvify cannot be offered for these totals
     */
    public function resolve(array $totals, array $ratesFromBase = []): ?array
    {
        $orderCurrency = $this->code($totals['order_currency'] ?? '');
        $baseCurrency = $this->code($totals['base_currency'] ?? '');

        if ($this->isNativeCurrency($orderCurrency)) {
            return $this->result($totals['grand_total'] ?? 0, $orderCurrency, self::SOURCE_ORDER, 1.0);
        }
        if ($this->isNativeCurrency($baseCurrency)) {
            return $this->result($totals['base_grand_total'] ?? 0, $baseCurrency, self::SOURCE_BASE, 1.0);
        }
        foreach (['USD', 'EUR'] as $target) {
            $rate = $this->positiveRate($ratesFromBase[$target] ?? null);
            if ($rate !== null) {
                $converted = $this->toFloat($totals['base_grand_total'] ?? 0) * $rate;

                return $this->result($converted, $target, self::SOURCE_CONVERTED, $rate);
            }
        }

        return null;
    }

    /**
     * The order total in the currency an invoice was made in, computed the same way
     * as when the invoice was created (same source, same stored rate).
     *
     * @param array{order_currency?: mixed, grand_total?: mixed, base_currency?: mixed, base_grand_total?: mixed} $totals
     * @param mixed $rate
     * @return float|null null when it cannot be computed (for example the order currency changed)
     */
    public function expected(array $totals, string $source, string $invoiceCurrency, $rate): ?float
    {
        $invoiceCurrency = $this->code($invoiceCurrency);
        if (!$this->isNativeCurrency($invoiceCurrency)) {
            return null;
        }
        switch ($source) {
            case self::SOURCE_ORDER:
                return $this->code($totals['order_currency'] ?? '') === $invoiceCurrency
                    ? $this->roundMoney($totals['grand_total'] ?? 0)
                    : null;
            case self::SOURCE_BASE:
                return $this->code($totals['base_currency'] ?? '') === $invoiceCurrency
                    ? $this->roundMoney($totals['base_grand_total'] ?? 0)
                    : null;
            case self::SOURCE_CONVERTED:
                $positive = $this->positiveRate($rate);

                return $positive === null
                    ? null
                    : $this->roundMoney($this->toFloat($totals['base_grand_total'] ?? 0) * $positive);
            default:
                return null;
        }
    }

    /**
     * @param mixed $value
     */
    public function positiveRate($value): ?float
    {
        if (!is_numeric($value)) {
            return null;
        }
        $rate = (float) $value;

        return is_finite($rate) && $rate > 0 ? $rate : null;
    }

    /**
     * @param mixed $amount
     * @return array{amount: float, amount_currency: string, source: string, rate: float}|null
     */
    private function result($amount, string $currency, string $source, float $rate): ?array
    {
        $rounded = $this->roundMoney($amount);
        if (!is_finite($rounded) || $rounded < self::MIN_AMOUNT || $rounded > self::MAX_AMOUNT) {
            return null;
        }

        return ['amount' => $rounded, 'amount_currency' => $currency, 'source' => $source, 'rate' => $rate];
    }

    private function nudge(float $value): float
    {
        if (!is_finite($value) || $value === 0.0) {
            return $value;
        }

        return $value + ($value > 0 ? 1e-9 : -1e-9);
    }

    /**
     * @param mixed $value
     */
    private function code($value): string
    {
        return is_string($value) ? strtoupper(trim($value)) : '';
    }

    /**
     * @param mixed $value
     */
    private function toFloat($value): float
    {
        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }
        if (is_string($value) && is_numeric(trim($value))) {
            return (float) trim($value);
        }

        return 0.0;
    }
}
