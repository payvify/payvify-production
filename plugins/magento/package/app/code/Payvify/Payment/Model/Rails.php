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
 * The networks and coins Payvify settles on, and the "Coins offered" setting.
 *
 * Pure PHP (no Magento classes), so the rules can be unit-tested on their own.
 * By default no network or currency is sent and the customer chooses on the
 * Payvify payment page among every coin enabled on the merchant's Payvify
 * store. A merchant can instead offer exactly one network and coin pair.
 */
class Rails
{
    /** Setting value for "the customer chooses": nothing is sent. */
    public const CUSTOMER_CHOICE = 'customer_choice';

    public const CUSTOMER_CHOICE_LABEL = 'Customer chooses on the Payvify payment page (every coin enabled on your store)';

    /** network:CURRENCY => label, in the order the Payvify payment page lists them. */
    public const PAIRS = [
        'base:USDC' => 'USDC on Base',
        'base:USDT' => 'USDT on Base',
        'base:EURC' => 'EURC on Base',
        'base:ETH' => 'ETH on Base',
        'polygon:USDC' => 'USDC on Polygon',
        'polygon:USDT' => 'USDT on Polygon',
        'polygon:POL' => 'POL on Polygon',
        'arbitrum:USDC' => 'USDC on Arbitrum One',
        'arbitrum:USDT' => 'USDT on Arbitrum One',
        'arbitrum:ETH' => 'ETH on Arbitrum One',
        'bsc:USDC' => 'USDC on BNB Smart Chain',
        'bsc:USDT' => 'USDT on BNB Smart Chain',
        'bsc:BNB' => 'BNB on BNB Smart Chain',
        'solana:USDC' => 'USDC on Solana',
        'solana:USDT' => 'USDT on Solana',
        'solana:EURC' => 'EURC on Solana',
        'solana:SOL' => 'SOL on Solana',
        'bitcoin:BTC' => 'Bitcoin (BTC)',
        'litecoin:LTC' => 'Litecoin (LTC)',
        'dogecoin:DOGE' => 'Dogecoin (DOGE)',
        'tron:USDT' => 'USDT on TRON (TRC-20)',
        'tron:TRX' => 'TRON (TRX)',
    ];

    /** Display names of the networks, for order notes. */
    public const NETWORK_NAMES = [
        'base' => 'Base',
        'polygon' => 'Polygon',
        'arbitrum' => 'Arbitrum One',
        'bsc' => 'BNB Smart Chain',
        'solana' => 'Solana',
        'bitcoin' => 'Bitcoin',
        'litecoin' => 'Litecoin',
        'dogecoin' => 'Dogecoin',
        'tron' => 'TRON',
    ];

    /**
     * Every choice of the "Coins offered" setting: the customer choice first, then the 22 pairs.
     *
     * @return array<string, string> value => label
     */
    public function labels(): array
    {
        return [self::CUSTOMER_CHOICE => self::CUSTOMER_CHOICE_LABEL] + self::PAIRS;
    }

    /**
     * True for the customer choice and for each of the 22 pairs, nothing else.
     *
     * @param mixed $value
     */
    public function isValidChoice($value): bool
    {
        if (!is_string($value)) {
            return false;
        }

        return $value === self::CUSTOMER_CHOICE || array_key_exists($value, self::PAIRS);
    }

    /**
     * The saved setting, or the customer choice when it is empty or unknown.
     *
     * @param mixed $value
     */
    public function normalizeChoice($value): string
    {
        $value = is_string($value) ? trim($value) : '';

        return $this->isValidChoice($value) ? $value : self::CUSTOMER_CHOICE;
    }

    /**
     * What to send to Payvify for a setting value.
     *
     * @param mixed $value
     * @return array{network: string, currency: string}|null null for the customer
     *         choice (send neither field) and for anything that is not one of the 22 pairs
     */
    public function parse($value): ?array
    {
        if (!is_string($value) || !array_key_exists($value, self::PAIRS)) {
            return null;
        }
        $parts = explode(':', $value, 2);

        return ['network' => $parts[0], 'currency' => $parts[1]];
    }

    /**
     * "Base" for "base"; an unknown network is shown as Payvify sent it.
     */
    public function networkName(string $network): string
    {
        return self::NETWORK_NAMES[$network] ?? $network;
    }

    /**
     * The label of a setting value, e.g. "USDC on Base".
     */
    public function label(string $value): string
    {
        $labels = $this->labels();

        return $labels[$value] ?? $labels[self::CUSTOMER_CHOICE];
    }
}
