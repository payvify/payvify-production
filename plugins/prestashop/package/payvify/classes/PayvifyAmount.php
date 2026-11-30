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
 * Amounts and currencies. Pure PHP.
 *
 * Payvify invoices are made in USD or EUR. A cart in USD or EUR is sent as it
 * is; a cart in any other currency is converted to USD with the shop's own
 * exchange rates and the rate used is stored with the invoice, so the paid
 * amount can be checked later with exactly the same conversion.
 */
class PayvifyAmount
{
    /** Allowed difference between the amount Payvify reports and the order total. */
    const TOLERANCE_CENTS = 1;

    /**
     * @param string $iso
     *
     * @return bool true for the currencies Payvify takes as they are
     */
    public static function isNativeCurrency($iso)
    {
        return in_array(strtoupper((string) $iso), array('USD', 'EUR'), true);
    }

    /**
     * Rounds to cents, stripping binary noise first (10.005 stays 10.01).
     *
     * @param mixed $value
     *
     * @return float
     */
    public static function roundMoney($value)
    {
        return round(round((float) $value, 6), 2);
    }

    /**
     * @param mixed $value
     *
     * @return int
     */
    public static function toCents($value)
    {
        return (int) round(round((float) $value, 6) * 100);
    }

    /**
     * USD for one unit of a shop currency. PrestaShop stores each currency's
     * conversion_rate as "units of this currency for 1 unit of the default currency".
     *
     * @param float $fromRate conversion_rate of the cart currency
     * @param float $usdRate conversion_rate of USD
     * @param bool $fromIsDefault the cart currency is the shop default (rate 1 by definition)
     * @param bool $usdIsDefault USD is the shop default
     *
     * @return float|null null when a rate is missing or not positive
     */
    public static function usdRate($fromRate, $usdRate, $fromIsDefault, $usdIsDefault)
    {
        $from = $fromIsDefault ? 1.0 : (float) $fromRate;
        $usd = $usdIsDefault ? 1.0 : (float) $usdRate;
        if (!($from > 0) || !($usd > 0) || !is_finite($from) || !is_finite($usd)) {
            return null;
        }

        return $usd / $from;
    }

    /**
     * What to send to Payvify for an order total.
     *
     * @param float $orderTotal total in the order currency
     * @param string $orderIso ISO code of the order currency
     * @param float|null $usdPerUnit USD for one unit of the order currency (ignored for USD and EUR)
     *
     * @return array|null array('amount' => float, 'amount_currency' => 'USD'|'EUR', 'rate' => float,
     *                    'converted' => bool), or null when the currency cannot be converted
     */
    public static function invoiceAmount($orderTotal, $orderIso, $usdPerUnit)
    {
        $iso = strtoupper((string) $orderIso);
        if (self::isNativeCurrency($iso)) {
            return array(
                'amount' => self::roundMoney($orderTotal),
                'amount_currency' => $iso,
                'rate' => 1.0,
                'converted' => false,
            );
        }
        if ($usdPerUnit === null || !is_numeric($usdPerUnit) || !((float) $usdPerUnit > 0)) {
            return null;
        }

        return array(
            'amount' => self::roundMoney((float) $orderTotal * (float) $usdPerUnit),
            'amount_currency' => 'USD',
            'rate' => (float) $usdPerUnit,
            'converted' => true,
        );
    }

    /**
     * The order total expressed in the currency the invoice was made in, using
     * the rate stored when the invoice was created.
     *
     * @param float $orderTotal current total in the order currency
     * @param string $orderIso
     * @param string $invoiceCurrency USD or EUR
     * @param float $rate stored rate (1 when nothing was converted)
     *
     * @return float
     */
    public static function expectedInInvoiceCurrency($orderTotal, $orderIso, $invoiceCurrency, $rate)
    {
        if (strtoupper((string) $orderIso) === strtoupper((string) $invoiceCurrency)) {
            return self::roundMoney($orderTotal);
        }

        return self::roundMoney((float) $orderTotal * (float) $rate);
    }

    /**
     * @param mixed $a
     * @param mixed $b
     *
     * @return bool true when the two amounts differ by at most 0.01
     */
    public static function matches($a, $b)
    {
        return abs(self::toCents($a) - self::toCents($b)) <= self::TOLERANCE_CENTS;
    }

    /**
     * Checks the amount of a paid invoice, as Payvify reports it in a webhook
     * or a status answer, against what the order expects.
     *
     * requested_amount is in amount_currency (the currency the invoice was made
     * in); base_amount is always USD. When requested_amount is present it is
     * compared, and for USD invoices base_amount must agree too. Without it,
     * only a USD invoice can be checked (with base_amount).
     *
     * @param array $reported fields from Payvify: requested_amount, amount_currency, base_amount
     * @param float $expected order total in the invoice currency
     * @param string $invoiceCurrency USD or EUR, as stored when the invoice was created
     *
     * @return array array('ok' => bool, 'reason' => string)
     */
    public static function check(array $reported, $expected, $invoiceCurrency)
    {
        $invoiceCurrency = strtoupper((string) $invoiceCurrency);
        $reportedCurrency = isset($reported['amount_currency']) && is_string($reported['amount_currency'])
            ? strtoupper($reported['amount_currency'])
            : '';
        $hasRequested = isset($reported['requested_amount']) && is_numeric($reported['requested_amount']);
        $hasBase = isset($reported['base_amount']) && is_numeric($reported['base_amount']);
        $expectedText = self::format($expected) . ' ' . $invoiceCurrency;

        if ($hasRequested && $reportedCurrency !== '') {
            if ($reportedCurrency !== $invoiceCurrency) {
                return self::fail('Payvify reports the invoice in ' . $reportedCurrency . ', but it was created in ' . $invoiceCurrency . '.');
            }
            if (!self::matches($reported['requested_amount'], $expected)) {
                return self::fail('Payvify reports ' . self::format($reported['requested_amount']) . ' ' . $reportedCurrency . ', the order total is ' . $expectedText . '.');
            }
            if ($invoiceCurrency === 'USD' && $hasBase && !self::matches($reported['base_amount'], $expected)) {
                return self::fail('Payvify reports a USD value of ' . self::format($reported['base_amount']) . ', the order total is ' . $expectedText . '.');
            }

            return array('ok' => true, 'reason' => '');
        }

        if (!$hasBase) {
            return self::fail('Payvify did not report the invoice amount.');
        }
        if ($invoiceCurrency !== 'USD') {
            return self::fail('Payvify reported only a USD value (' . self::format($reported['base_amount']) . ' USD) for an invoice made in ' . $invoiceCurrency . '.');
        }
        if (!self::matches($reported['base_amount'], $expected)) {
            return self::fail('Payvify reports ' . self::format($reported['base_amount']) . ' USD, the order total is ' . $expectedText . '.');
        }

        return array('ok' => true, 'reason' => '');
    }

    /**
     * @param mixed $value
     *
     * @return string
     */
    public static function format($value)
    {
        return number_format(self::roundMoney($value), 2, '.', '');
    }

    /**
     * @param string $reason
     *
     * @return array
     */
    private static function fail($reason)
    {
        return array('ok' => false, 'reason' => $reason);
    }
}
