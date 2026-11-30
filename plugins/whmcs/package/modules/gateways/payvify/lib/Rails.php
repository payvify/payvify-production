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
 * The network and coin pairs Payvify accepts, and the "customer chooses" default.
 */
final class Rails
{
    /** Setting value: send no network or coin, the customer picks one on the Payvify payment page. */
    const CUSTOMER_CHOICE = 'customer';

    const CUSTOMER_CHOICE_LABEL = 'Customer chooses on the Payvify payment page (every coin enabled on your store)';

    /**
     * Every mainnet pair, as "network:COIN" => label.
     *
     * @return array<string, string>
     */
    public static function pairs()
    {
        return array(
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
        );
    }

    /**
     * The "Coins offered" dropdown: the customer choice first (the default), then each pair.
     *
     * @return array<string, string>
     */
    public static function options()
    {
        return array(self::CUSTOMER_CHOICE => self::CUSTOMER_CHOICE_LABEL) + self::pairs();
    }

    /**
     * @param mixed $choice
     *
     * @return bool
     */
    public static function isValidChoice($choice)
    {
        if (!is_string($choice)) {
            return false;
        }

        return $choice === self::CUSTOMER_CHOICE || array_key_exists($choice, self::pairs());
    }

    /**
     * Splits one pair into the fields the API takes.
     *
     * @param mixed $choice
     *
     * @return array|null array('network' => 'base', 'currency' => 'USDC'), or null for the
     *                    customer choice (and for anything that is not a known pair)
     */
    public static function split($choice)
    {
        if (!is_string($choice) || $choice === self::CUSTOMER_CHOICE || !array_key_exists($choice, self::pairs())) {
            return null;
        }
        $parts = explode(':', $choice, 2);

        return array('network' => $parts[0], 'currency' => $parts[1]);
    }

    /**
     * The name of a network as people know it, for notes and logs.
     *
     * @param mixed $network
     *
     * @return string
     */
    public static function networkName($network)
    {
        $names = array(
            'base' => 'Base',
            'polygon' => 'Polygon',
            'arbitrum' => 'Arbitrum One',
            'bsc' => 'BNB Smart Chain',
            'solana' => 'Solana',
            'bitcoin' => 'Bitcoin',
            'litecoin' => 'Litecoin',
            'dogecoin' => 'Dogecoin',
            'tron' => 'TRON',
        );
        $key = is_string($network) ? strtolower(trim($network)) : '';
        if (isset($names[$key])) {
            return $names[$key];
        }

        return $key === '' ? 'an unknown network' : Settings::cleanText($key, 32);
    }
}
