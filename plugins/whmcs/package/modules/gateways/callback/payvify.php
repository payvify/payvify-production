<?php
/**
 * Payvify crypto payments for WHMCS: webhook.
 *
 * Payvify POSTs signed JSON here (the callback_url of every invoice the module
 * creates). The signature is checked before anything else; see
 * modules/gateways/payvify/lib/Webhook.php for the rules and answers.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See modules/gateways/payvify/LICENSE.txt.
 * @link      https://payvify.io/integrations/whmcs
 */
require_once __DIR__ . '/../../../init.php';
require_once __DIR__ . '/../../../includes/gatewayfunctions.php';
require_once __DIR__ . '/../../../includes/invoicefunctions.php';
require_once __DIR__ . '/../payvify/lib/bootstrap.php';

\Payvify\Whmcs\Entry::serveWebhook();
