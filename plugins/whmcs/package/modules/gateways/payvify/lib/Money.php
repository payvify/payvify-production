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
 * Amounts and currencies. Pure PHP.
 *
 * Payvify invoices are made in USD or EUR. A WHMCS invoice in USD or EUR is sent
 * as it is. An invoice in any other currency is converted with the exchange
 * rates in Configuration > System Settings > Currencies (to USD, or to EUR when USD is not set
 * up), and the rate is stored with the Payvify invoice. The payment is always
 * recorded in WHMCS in the invoice's own currency, for the balance that was quoted.
 */
final class Money
{
    /** Allowed difference between the amount Payvify reports and the amount that was asked for. */
    const TOLERANCE_CENTS = 1;

    /**
     * @param mixed $code
     *
     * @return bool true for the currencies Payvify takes as they are
     */
    public static function isNative($code)
    {
        return in_array(strtoupper(trim((string) $code)), array('USD', 'EUR'), true);
    }

    /**
     * Rounds to cents, stripping binary noise first (10.005 stays 10.01).
     *
     * @param mixed $value
     *
     * @return float
     */
    public static function round($value)
    {
        return round(round((float) $value, 6), 2);
    }

    /**
     * @param mixed $value
     *
     * @return int
     */
    public static function cents($value)
    {
        return (int) round(round((float) $value, 6) * 100);
    }

    /**
     * @param mixed $value
     *
     * @return string "12.30"
     */
    public static function format($value)
    {
        return number_format(self::round($value), 2, '.', '');
    }

    /**
     * @param mixed $a
     * @param mixed $b
     *
     * @return bool true when the two amounts differ by at most 0.01
     */
    public static function matches($a, $b)
    {
        return abs(self::cents($a) - self::cents($b)) <= self::TOLERANCE_CENTS;
    }

    /**
     * Finds a currency by code in the rows of tblcurrencies.
     *
     * @param array $currencies list of array('code' => 'GBP', 'rate' => 0.79, 'default' => false)
     * @param string $code
     *
     * @return array|null
     */
    public static function findCurrency(array $currencies, $code)
    {
        $code = strtoupper(trim((string) $code));
        foreach ($currencies as $currency) {
            if (is_array($currency) && isset($currency['code']) && strtoupper(trim((string) $currency['code'])) === $code) {
                return $currency;
            }
        }

        return null;
    }

    /**
     * Units of $to for one unit of $from. WHMCS stores each currency's rate as
     * "units of this currency for 1 unit of the default currency"; the default
     * currency is 1 by definition.
     *
     * @param array $from
     * @param array $to
     *
     * @return float|null null when a rate is missing or not positive
     */
    public static function conversionRate(array $from, array $to)
    {
        $fromRate = !empty($from['default']) ? 1.0 : (isset($from['rate']) ? (float) $from['rate'] : 0.0);
        $toRate = !empty($to['default']) ? 1.0 : (isset($to['rate']) ? (float) $to['rate'] : 0.0);
        if (!is_finite($fromRate) || !is_finite($toRate) || !($fromRate > 0) || !($toRate > 0)) {
            return null;
        }

        return $toRate / $fromRate;
    }

    /**
     * What to send to Payvify for an invoice balance.
     *
     * @param mixed $balance balance due, in the invoice currency
     * @param string $code ISO code of the invoice currency (the client's currency)
     * @param array $currencies the rows of tblcurrencies
     *
     * @return array|null array('amount' => float, 'amount_currency' => 'USD'|'EUR', 'rate' => float,
     *                    'converted' => bool), or null when the currency cannot be converted
     */
    public static function invoiceAmount($balance, $code, array $currencies)
    {
        $code = strtoupper(trim((string) $code));
        $amount = self::round($balance);
        if (self::isNative($code)) {
            return array('amount' => $amount, 'amount_currency' => $code, 'rate' => 1.0, 'converted' => false);
        }
        if ($code === '' || !preg_match('/^[A-Z0-9]{2,10}$/D', $code)) {
            return null;
        }
        $from = self::findCurrency($currencies, $code);
        if ($from === null) {
            return null;
        }
        foreach (array('USD', 'EUR') as $target) {
            $to = self::findCurrency($currencies, $target);
            if ($to === null) {
                continue;
            }
            $rate = self::conversionRate($from, $to);
            if ($rate === null) {
                continue;
            }

            return array(
                'amount' => self::round($amount * $rate),
                'amount_currency' => $target,
                'rate' => $rate,
                'converted' => true,
            );
        }

        return null;
    }

    /**
     * @param string $code
     * @param array $currencies
     *
     * @return bool true when invoices in this currency can be paid through Payvify
     */
    public static function canPay($code, array $currencies)
    {
        return self::invoiceAmount(100, $code, $currencies) !== null;
    }

    /**
     * Checks the amount of a paid invoice, as Payvify reports it in a webhook or a
     * status answer, against what this module asked for.
     *
     * requested_amount is in amount_currency (the currency the invoice was made in);
     * base_amount is always USD. When requested_amount is present it is compared,
     * and for USD invoices base_amount must agree too. Without it, only a USD
     * invoice can be checked (with base_amount).
     *
     * @param array $reported fields from Payvify: requested_amount, amount_currency, base_amount
     * @param mixed $expected the amount sent when the invoice was created
     * @param string $invoiceCurrency USD or EUR, as sent when the invoice was created
     *
     * @return array array('ok' => bool, 'reason' => string)
     */
    public static function checkReport(array $reported, $expected, $invoiceCurrency)
    {
        $invoiceCurrency = strtoupper(trim((string) $invoiceCurrency));
        $reportedCurrency = isset($reported['amount_currency']) && is_string($reported['amount_currency'])
            ? strtoupper(trim($reported['amount_currency']))
            : '';
        $hasRequested = isset($reported['requested_amount']) && is_numeric($reported['requested_amount']);
        $hasBase = isset($reported['base_amount']) && is_numeric($reported['base_amount']);
        $expectedText = self::format($expected) . ' ' . $invoiceCurrency;

        if ($hasRequested && $reportedCurrency !== '') {
            if ($reportedCurrency !== $invoiceCurrency) {
                return self::fail('Payvify reports the invoice in ' . self::code($reportedCurrency) . ', but it was created in ' . $invoiceCurrency . '.');
            }
            if (!self::matches($reported['requested_amount'], $expected)) {
                return self::fail('Payvify reports ' . self::format($reported['requested_amount']) . ' ' . $invoiceCurrency . ', the amount asked for was ' . $expectedText . '.');
            }
            if ($invoiceCurrency === 'USD' && $hasBase && !self::matches($reported['base_amount'], $expected)) {
                return self::fail('Payvify reports a USD value of ' . self::format($reported['base_amount']) . ', the amount asked for was ' . $expectedText . '.');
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
            return self::fail('Payvify reports ' . self::format($reported['base_amount']) . ' USD, the amount asked for was ' . $expectedText . '.');
        }

        return array('ok' => true, 'reason' => '');
    }

    /**
     * A currency code that is safe to repeat in a note.
     *
     * @param string $code
     *
     * @return string
     */
    private static function code($code)
    {
        return preg_match('/^[A-Z0-9]{2,10}$/D', $code) ? $code : 'another currency';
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
