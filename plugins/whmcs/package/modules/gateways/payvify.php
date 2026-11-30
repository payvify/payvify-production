<?php
/**
 * Payvify crypto payments for WHMCS: the payment gateway module.
 *
 * Clients pay an invoice with USDC, USDT, Bitcoin, Ethereum, Solana and other
 * coins on the Payvify payment page. The payment goes straight to the merchant's
 * own wallet (Payvify never holds it), and the invoice is marked paid from a
 * signed webhook, with a status check as the fallback.
 *
 * Files (unzip the package into the WHMCS root folder):
 *   modules/gateways/payvify.php            this file
 *   modules/gateways/callback/payvify.php   webhook
 *   modules/gateways/payvify/pay.php        the Pay now form posts here
 *   modules/gateways/payvify/return.php     the client comes back here from the payment page
 *   modules/gateways/payvify/lib/           the module classes
 *   includes/hooks/payvify_poll.php         status check after each WHMCS cron run
 *   includes/hooks/payvify_pages.php        checkout filter, admin invoice panel, Test connection
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See modules/gateways/payvify/LICENSE.txt.
 * @link      https://payvify.io/integrations/whmcs
 * @version   1.0.0
 */
if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

require_once __DIR__ . '/payvify/lib/bootstrap.php';

/**
 * @return array
 */
function payvify_MetaData()
{
    return \Payvify\Whmcs\Module::metaData();
}

/**
 * @return array
 */
function payvify_config()
{
    return \Payvify\Whmcs\Module::config();
}

/**
 * Called by WHMCS when the settings are saved: refuses values that cannot work.
 *
 * @param array $params
 */
function payvify_config_validate(array $params)
{
    \Payvify\Whmcs\Module::validateConfig($params);
}

/**
 * The Pay now button on the invoice.
 *
 * @param array $params
 *
 * @return string
 */
function payvify_link($params)
{
    return \Payvify\Whmcs\Module::link(is_array($params) ? $params : array());
}
