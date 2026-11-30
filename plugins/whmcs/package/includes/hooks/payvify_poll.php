<?php
/**
 * Payvify crypto payments for WHMCS: status check after each WHMCS cron run.
 *
 * A firewall or Cloudflare rule can block webhooks. After every cron run this
 * hook asks Payvify for the status of up to 20 recent unpaid invoices (GET, no
 * key) and records the payments with the same rules as the webhook. See
 * modules/gateways/payvify/lib/Poller.php.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See modules/gateways/payvify/LICENSE.txt.
 * @link      https://payvify.io/integrations/whmcs
 */
if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

add_hook('AfterCronJob', 1, function ($vars) {
    $bootstrap = __DIR__ . '/../../modules/gateways/payvify/lib/bootstrap.php';
    if (!is_file($bootstrap)) {
        return;
    }
    try {
        require_once $bootstrap;
        \Payvify\Whmcs\Poller::runFromCron(time());
    } catch (\Throwable $e) {
        if (function_exists('logActivity')) {
            logActivity('Payvify: the payment check after the WHMCS cron failed: ' . substr(strip_tags($e->getMessage()), 0, 300));
        }
    }
});
