<?php
/**
 * Payvify crypto payments for WHMCS: the client comes back here from the
 * Payvify payment page (the success_url of each invoice).
 *
 * Landing here proves nothing, so the payment is checked with Payvify first and
 * recorded when it is paid; then the client sees the invoice.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.txt in this folder.
 * @link      https://payvify.io/integrations/whmcs
 */
require_once __DIR__ . '/../../../init.php';
require_once __DIR__ . '/../../../includes/gatewayfunctions.php';
require_once __DIR__ . '/../../../includes/invoicefunctions.php';
require_once __DIR__ . '/lib/bootstrap.php';

\Payvify\Whmcs\Entry::serveReturn();
