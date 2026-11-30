<?php
// Child process for the "PHP stops while WHMCS records the payment" tests:
// applies a paid report with a file-backed store (PAYVIFY_HARNESS_DB) while the
// addInvoicePayment stub calls exit() before or after recording
// (PAYVIFY_EXIT_AT = before | after). The parent then reads the store.
use Payvify\Whmcs\Payments;
use Payvify\Whmcs\Platform;
use Payvify\Whmcs\Settings;

error_reporting(E_ALL);
$pkg = rtrim(getenv('PAYVIFY_PKG') ?: '/pkg', '/');
define('ROOTDIR', $pkg);
require __DIR__ . '/stubs.php';
require $pkg . '/modules/gateways/payvify.php';

$params = json_decode((string) getenv('PAYVIFY_PARAMS'), true);
$row = json_decode((string) getenv('PAYVIFY_ROW'), true);
$report = json_decode((string) getenv('PAYVIFY_REPORT'), true);
$GLOBALS['whmcs_gateway_params'] = $params;
$GLOBALS['whmcs_add_payment_exit'] = (string) getenv('PAYVIFY_EXIT_AT');

$platform = new Platform($params, Settings::fromParams($params));
(new Payments($platform))->applyReport($row, $report, 'poll', time());
echo "addInvoicePayment returned\n";
exit(0);
