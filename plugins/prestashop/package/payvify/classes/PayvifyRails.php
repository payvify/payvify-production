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
 * The network and coin pairs a customer can pay with, and the names and
 * explorer links shown for them. Pure PHP: no PrestaShop classes.
 */
class PayvifyRails
{
    /** Value of the "Coins offered" setting that lets the customer choose on the Payvify page. */
    const CUSTOMER_CHOICE = 'customer_choice';

    /**
     * Every mainnet pair Payvify accepts, in the order Payvify shows them.
     *
     * @return array<string, string> "network:COIN" => label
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
     * @param mixed $value
     *
     * @return bool true for the customer-choice value or one of the 22 pairs
     */
    public static function isValidChoice($value)
    {
        if (!is_string($value)) {
            return false;
        }

        return $value === self::CUSTOMER_CHOICE || array_key_exists($value, self::pairs());
    }

    /**
     * Splits a "network:COIN" setting into the two API fields.
     *
     * @param mixed $value
     *
     * @return array|null array('network' => 'base', 'currency' => 'USDC'), or null when the
     *                    customer chooses (nothing is sent) or the value is not a known pair
     */
    public static function parse($value)
    {
        if (!is_string($value) || !array_key_exists($value, self::pairs())) {
            return null;
        }
        $parts = explode(':', $value, 2);

        return array('network' => $parts[0], 'currency' => $parts[1]);
    }

    /**
     * @param string $network
     *
     * @return string human name, or the key itself when unknown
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
        $network = is_string($network) ? $network : '';

        return isset($names[$network]) ? $names[$network] : $network;
    }

    /**
     * Link to the transaction on the network's public explorer.
     *
     * @param string $network
     * @param string $txHash
     *
     * @return string empty when the network or the hash is not usable
     */
    public static function explorerTxUrl($network, $txHash)
    {
        $txHash = is_string($txHash) ? $txHash : '';
        if (!preg_match('/^[A-Za-z0-9]{16,128}$/', $txHash)) {
            return '';
        }
        switch ($network) {
            case 'base':
                return 'https://basescan.org/tx/' . $txHash;
            case 'polygon':
                return 'https://polygonscan.com/tx/' . $txHash;
            case 'arbitrum':
                return 'https://arbiscan.io/tx/' . $txHash;
            case 'bsc':
                return 'https://bscscan.com/tx/' . $txHash;
            case 'solana':
                return 'https://solscan.io/tx/' . $txHash;
            case 'bitcoin':
                return 'https://mempool.space/tx/' . $txHash;
            case 'litecoin':
                return 'https://litecoinspace.org/tx/' . $txHash;
            case 'dogecoin':
                return 'https://dogechain.com/tx/' . $txHash;
            case 'tron':
                return 'https://tronscan.org/#/transaction/' . $txHash;
            default:
                return '';
        }
    }
}
