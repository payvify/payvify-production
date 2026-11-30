<?php
/**
 * Payvify crypto payments for WHMCS: the Pay now form posts here.
 *
 * Checks the signed token and that the invoice is unpaid, reuses the open
 * Payvify invoice for this balance or creates one, then sends the client to the
 * Payvify payment page. Nothing is created on a page view or a plain link.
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

\Payvify\Whmcs\Entry::servePay();
