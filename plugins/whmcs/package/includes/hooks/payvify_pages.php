<?php
/**
 * Payvify crypto payments for WHMCS: page hooks.
 *
 *   ClientAreaPageCart           hides Payvify at checkout when the cart currency
 *                                cannot be converted to USD or EUR, or the settings
 *                                are incomplete
 *   AdminInvoicesControlsOutput  the Payvify invoices of an invoice, with
 *                                "Check payment status now"
 *   AdminAreaHeaderOutput        the Test connection result on the gateway settings page
 *
 * Each hook does nothing unless Payvify is involved, and never stops the page.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See modules/gateways/payvify/LICENSE.txt.
 * @link      https://payvify.io/integrations/whmcs
 */
if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

if (!function_exists('payvify_hooks_bootstrap')) {
    /**
     * @return bool true when the module classes are loaded
     */
    function payvify_hooks_bootstrap()
    {
        $bootstrap = __DIR__ . '/../../modules/gateways/payvify/lib/bootstrap.php';
        if (!is_file($bootstrap)) {
            return false;
        }
        require_once $bootstrap;

        return true;
    }
}

add_hook('ClientAreaPageCart', 1, function ($vars) {
    if (!is_array($vars) || empty($vars['gateways']) || !is_array($vars['gateways'])) {
        return array();
    }
    try {
        return payvify_hooks_bootstrap() ? \Payvify\Whmcs\AdminUi::cartGateways($vars) : array();
    } catch (\Throwable $e) {
        return array();
    }
});

add_hook('AdminInvoicesControlsOutput', 1, function ($vars) {
    $invoiceId = is_array($vars) && isset($vars['invoiceid']) ? (int) $vars['invoiceid'] : 0;
    if ($invoiceId <= 0) {
        return '';
    }
    try {
        return payvify_hooks_bootstrap() ? \Payvify\Whmcs\AdminUi::invoicePanel($invoiceId, $_GET, time()) : '';
    } catch (\Throwable $e) {
        return '';
    }
});

add_hook('AdminAreaHeaderOutput', 1, function ($vars) {
    if (empty($_GET['payvify_test'])) {
        return '';
    }
    $page = is_array($vars) && isset($vars['filename']) ? (string) $vars['filename'] : basename(isset($_SERVER['SCRIPT_NAME']) ? (string) $_SERVER['SCRIPT_NAME'] : '', '.php');
    if ($page !== 'configgateways') {
        return '';
    }
    try {
        return payvify_hooks_bootstrap() ? \Payvify\Whmcs\AdminUi::testConnectionNotice($_GET) : '';
    } catch (\Throwable $e) {
        return '';
    }
});
