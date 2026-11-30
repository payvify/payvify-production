<?php
/**
 * Payvify crypto payments for WHMCS: loads the module classes.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.txt in this folder's parent.
 * @link      https://payvify.io/integrations/whmcs
 */
if (!defined('WHMCS')) {
    die('This file cannot be accessed directly');
}

require_once __DIR__ . '/Rails.php';
require_once __DIR__ . '/Settings.php';
require_once __DIR__ . '/Money.php';
require_once __DIR__ . '/Security.php';
require_once __DIR__ . '/ApiClient.php';
require_once __DIR__ . '/Store.php';
require_once __DIR__ . '/Platform.php';
require_once __DIR__ . '/Payments.php';
require_once __DIR__ . '/Webhook.php';
require_once __DIR__ . '/Poller.php';
require_once __DIR__ . '/Html.php';
require_once __DIR__ . '/Module.php';
require_once __DIR__ . '/Entry.php';
require_once __DIR__ . '/AdminUi.php';
